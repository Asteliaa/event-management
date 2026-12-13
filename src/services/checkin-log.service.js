// Журнал сканов чек-ина в MongoDB: запись попыток и статистика по ним.
// Запись не влияет на ответ сканеру: она выполняется после ответа и при любой ошибке только пишет предупреждение
const { QueryTypes } = require('sequelize')
const { sequelize, Event } = require('../models')
const mongo = require('../db/mongo')
const CheckinScan = require('../models/CheckinScan')
const ApiError = require('../utils/ApiError')
const config = require('../config')
const logger = require('../logger')
const { assertCanManageEvent } = require('./access')

const INTERVAL_MINUTES = 10
const INTERVAL_MS = INTERVAL_MINUTES * 60_000
const RECENT_LIMIT = 20
// Коды ошибок чек-ина (ответ сканеру) → причина отказа в журнале
const REASON_BY_CODE = {
  TICKET_INVALID: 'INVALID_SIGNATURE',
  TICKET_EXPIRED: 'EXPIRED',
  TICKET_WRONG_EVENT: 'WRONG_EVENT',
  REGISTRATION_CANCELLED: 'CANCELLED',
  EVENT_CANCELLED: 'CANCELLED',
  CHECKIN_NOT_OPEN: 'OUT_OF_WINDOW',
  CHECKIN_CLOSED: 'OUT_OF_WINDOW',
  TICKET_NOT_FOUND: 'NOT_FOUND'
}

const unavailable = () => new ApiError(503, 'Журнал сканов временно недоступен. Остальная статистика мероприятия работает.', {
  code: 'CHECKIN_LOG_UNAVAILABLE'
})

// Запись одной попытки. Возвращает promise, который никогда не отклоняется
const record = async ({ eventId, registrationId = null, scannedBy, result, reason = null, method = 'camera', at = new Date() }) => {
  try {
    if (!mongo.isAvailable()) throw new Error('MongoDB недоступна')
    await CheckinScan.create({
      eventId: String(eventId),
      registrationId: registrationId == null ? null : String(registrationId),
      scannedBy: String(scannedBy),
      result,
      reason: result === 'rejected' ? reason : null,
      method,
      instanceId: config.instanceId,
      at
    })
  } catch (err) {
    logger.warn(`Журнал сканов чек-ина: запись потеряна (${err.message})`)
  }
}

// Запись после ответа сканеру: ответ не ждет MongoDB
const recordLater = (entry) => {
  setImmediate(() => { record(entry) })
}

// Тип 10-минутного интервала: начало интервала (UTC) и число впущенных
const fillGaps = (rows) => {
  if (rows.length === 0) return []
  const byStart = new Map(rows.map((r) => [r.start.getTime(), r.count]))
  const first = rows[0].start.getTime()
  const last = rows[rows.length - 1].start.getTime()
  const out = []
  for (let t = first; t <= last; t += INTERVAL_MS) out.push({ start: new Date(t).toISOString(), count: byStart.get(t) || 0 })
  return out
}

// GET /events/:id/check-in/stats – организатор мероприятия или администратор
const stats = async (eventId, user) => {
  const event = await Event.findByPk(eventId, { attributes: ['id', 'title', 'status', 'organizerId', 'startsAt', 'endsAt', 'timezone'] })
  if (!event) throw ApiError.notFound('Мероприятие не найдено')
  assertCanManageEvent(user, event)
  if (!mongo.isAvailable()) throw unavailable()

  let facet
  try {
    ;[facet] = await CheckinScan.aggregate([
      { $match: { eventId: String(event.id) } },
      {
        $facet: {
          intervals: [
            { $match: { result: 'admitted' } },
            { $group: { _id: { $dateTrunc: { date: '$at', unit: 'minute', binSize: INTERVAL_MINUTES, timezone: 'UTC' } }, count: { $sum: 1 } } },
            { $sort: { _id: 1 } }
          ],
          results: [{ $group: { _id: '$result', count: { $sum: 1 } } }],
          reasons: [
            { $match: { result: 'rejected' } },
            { $group: { _id: '$reason', count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } }
          ],
          recent: [
            { $sort: { at: -1, _id: -1 } },
            { $limit: RECENT_LIMIT },
            { $project: { _id: 0, at: 1, result: 1, reason: 1, method: 1, registrationId: 1 } }
          ]
        }
      }
    ])
  } catch (err) {
    logger.warn(`Журнал сканов чек-ина: статистика недоступна (${err.message})`)
    throw unavailable()
  }

  const totals = { admitted: 0, already: 0, rejected: 0 }
  for (const row of facet.results) totals[row._id] = row.count

  // имя участника – из PostgreSQL по регистрации (этот метод виден только организатору мероприятия и администратору)
  const ids = [...new Set(facet.recent.map((s) => s.registrationId).filter(Boolean))]
  const names = new Map()
  if (ids.length > 0) {
    const rows = await sequelize.query(
      `SELECT r.id::text AS id, u.name FROM registrations r JOIN users u ON u.id = r.user_id
       WHERE r.event_id = :eventId AND r.id IN (:ids)`,
      { replacements: { eventId: event.id, ids }, type: QueryTypes.SELECT }
    )
    for (const row of rows) names.set(row.id, row.name)
  }

  return {
    event: { id: String(event.id), title: event.title, startsAt: event.startsAt, endsAt: event.endsAt, timezone: event.timezone },
    intervalMinutes: INTERVAL_MINUTES,
    totals: { ...totals, total: totals.admitted + totals.already + totals.rejected },
    reasons: facet.reasons.map((r) => ({ reason: r._id, count: r.count })),
    intervals: fillGaps(facet.intervals.map((r) => ({ start: r._id, count: r.count }))),
    recent: facet.recent.map((s) => ({
      at: s.at,
      result: s.result,
      reason: s.reason,
      method: s.method,
      participant: s.registrationId && names.has(s.registrationId) ? { name: names.get(s.registrationId) } : null
    }))
  }
}

module.exports = { record, recordLater, stats, REASON_BY_CODE, INTERVAL_MINUTES, RECENT_LIMIT }

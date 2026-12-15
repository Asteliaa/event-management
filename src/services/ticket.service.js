const QRCode = require('qrcode')
const { sequelize, Event, Registration } = require('../models')
const ApiError = require('../utils/ApiError')
const config = require('../config')
const ticket = require('../utils/ticket')
const notify = require('../socket/notify')
const { canManageEvent } = require('./access')
const checkinLog = require('./checkin-log.service')

const EVENT_FIELDS = ['id', 'title', 'type', 'status', 'startsAt', 'endsAt', 'timezone', 'organizerId']

const refuse = (status, code, message) => new ApiError(status, message, { code })

const issue = async (registrationId, user) => {
  const registration = await Registration.findByPk(registrationId, {
    include: [{ association: 'event', attributes: EVENT_FIELDS }]
  })
  if (!registration || String(registration.userId) !== String(user.id)) {
    throw ApiError.notFound('Регистрация не найдена')
  }
  if (registration.status === 'cancelled') throw ApiError.conflict('Регистрация отменена', 'REGISTRATION_CANCELLED')
  const { event } = registration
  if (event.status === 'cancelled') throw ApiError.conflict('Мероприятие отменено', 'EVENT_CANCELLED')
  if (!event.startsAt) throw ApiError.conflict('Дата мероприятия еще не назначена', 'EVENT_NO_DATE')
  const expiresAt = ticket.expiresAtFor(event)
  if (expiresAt <= new Date()) throw ApiError.conflict('Мероприятие завершено', 'EVENT_FINISHED')
  const token = ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt })
  const qr = await QRCode.toString(token, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 })
  return {
    registration: String(registration.id),
    event: { id: String(event.id), title: event.title, startsAt: event.startsAt, endsAt: event.endsAt, timezone: event.timezone },
    token,
    qr,
    expiresAt,
    attended: registration.attended,
    checkedInAt: registration.attended ? registration.attendanceMarkedAt : null
  }
}

const counts = async (eventId, transaction) => {
  const [row] = await sequelize.query(
        `SELECT count(*) FILTER (WHERE attended)::int AS arrived, count(*)::int AS registered
         FROM registrations WHERE event_id = :eventId AND status <> 'cancelled'`,
        { replacements: { eventId }, type: 'SELECT', transaction }
  )
  return row
}

const windowOf = (event) => ({
  opensAt: new Date(new Date(event.startsAt).getTime() - config.ticket.checkInBeforeMinutes * 60_000),
  closesAt: ticket.expiresAtFor(event)
})

const performCheckIn = async (eventId, user, token, now, ctx) => {
  const event = await Event.findByPk(eventId, { attributes: EVENT_FIELDS })
  if (!event || event.status === 'draft') throw ApiError.notFound('Мероприятие не найдено')
  if (!canManageEvent(user, event)) throw ApiError.forbidden('Отмечать приход может только организатор мероприятия или администратор')
  ctx.eventId = event.id

  const parsed = ticket.verify(token, now)
  if (!parsed.ok && parsed.reason === 'expired') throw refuse(422, 'TICKET_EXPIRED', 'Срок действия билета истек')
  if (!parsed.ok) throw refuse(422, 'TICKET_INVALID', 'Билет недействителен: подпись не совпадает')
  if (parsed.eventId !== String(event.id)) throw refuse(422, 'TICKET_WRONG_EVENT', 'Билет выдан на другое мероприятие')

  const result = await sequelize.transaction(async (transaction) => {
    const registration = await Registration.findByPk(parsed.registrationId, {
      include: [{ association: 'user', attributes: ['id', 'name'] }],
      transaction,
      lock: { level: transaction.LOCK.UPDATE, of: Registration }
    })
    if (!registration || String(registration.eventId) !== String(event.id)) {
      ctx.reason = 'NOT_FOUND'
      throw refuse(422, 'TICKET_INVALID', 'Билет недействителен: регистрация не найдена')
    }
    ctx.registrationId = registration.id
    if (registration.status === 'cancelled') throw refuse(409, 'REGISTRATION_CANCELLED', 'Регистрация отменена')
    if (event.status === 'cancelled') throw refuse(409, 'EVENT_CANCELLED', 'Мероприятие отменено')
    const participant = { id: String(registration.userId), name: registration.user?.name ?? 'Участник' }
    if (registration.attended) {
      return { registration, participant, already: true }
    }
    const { opensAt, closesAt } = windowOf(event)
    if (now < opensAt) throw refuse(409, 'CHECKIN_NOT_OPEN', 'Отметка открывается за 2 часа до начала мероприятия')
    if (now > closesAt) throw refuse(409, 'CHECKIN_CLOSED', 'Мероприятие завершено, отметка закрыта')
    registration.set({ attended: true, attendanceMarkedAt: now, attendanceMarkedBy: user.id })
    await registration.save({ transaction })
    return { registration, participant, already: false }
  })

  const stats = await counts(event.id)
  const body = {
    status: result.already ? 'alreadyCheckedIn' : 'checkedIn',
    alreadyCheckedIn: result.already,
    checkedInAt: result.registration.attendanceMarkedAt,
    registration: String(result.registration.id),
    participant: result.participant,
    ...stats
  }
  if (!result.already) {
    notify.toRooms(notify.eventStaffRooms(event), 'checkin:new', { eventId: String(event.id), ...body })
  }
  return body
}

const checkIn = async (eventId, user, token, { now = new Date(), method = 'camera' } = {}) => {
  const ctx = {}
  const entry = (result, reason) => ({
    eventId: ctx.eventId, registrationId: ctx.registrationId, scannedBy: user.id, result, reason, method, at: now
  })
  try {
    const body = await performCheckIn(eventId, user, token, now, ctx)
    checkinLog.recordLater(entry(body.alreadyCheckedIn ? 'already' : 'admitted'))
    return body
  } catch (err) {
    if (ctx.eventId !== undefined && err instanceof ApiError) {
      checkinLog.recordLater(entry('rejected', ctx.reason || checkinLog.REASON_BY_CODE[err.code] || 'INVALID_SIGNATURE'))
    }
    throw err
  }
}

const summary = async (eventId, user) => {
  const event = await Event.findByPk(eventId, { attributes: EVENT_FIELDS })
  if (!event || (event.status === 'draft' && !canManageEvent(user, event))) throw ApiError.notFound('Мероприятие не найдено')
  if (!canManageEvent(user, event)) throw ApiError.forbidden('Сводка доступна организатору мероприятия и администратору')
  const arrived = await Registration.findAll({
    where: { eventId, attended: true, status: 'registered' },
    include: [{ association: 'user', attributes: ['id', 'name'] }],
    order: [['attendanceMarkedAt', 'DESC'], ['id', 'DESC']]
  })
  const { opensAt, closesAt } = event.startsAt ? windowOf(event) : {}
  return {
    event: { id: String(event.id), title: event.title, startsAt: event.startsAt, endsAt: event.endsAt, status: event.status },
    window: { opensAt, closesAt },
    ...(await counts(eventId)),
    list: arrived.map((r) => ({
      registration: String(r.id), participant: { id: String(r.userId), name: r.user?.name ?? 'Участник' }, checkedInAt: r.attendanceMarkedAt
    }))
  }
}

module.exports = { issue, checkIn, summary, windowOf }

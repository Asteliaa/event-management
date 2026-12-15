// Журнал сканов чек-ина (MongoDB, коллекция checkin_scans): запись каждого исхода, устойчивость к отказу MongoDB,
// агрегация статистики, права, отсутствие персональных данных
const request = require('supertest')
const app = require('../src/app')
const ticket = require('../src/utils/ticket')
const mongo = require('../src/db/mongo')
const config = require('../src/config')
const CheckinScan = require('../src/models/CheckinScan')
const checkinLog = require('../src/services/checkin-log.service')
const { Registration, Event } = require('../src/models')
const { useTestDB, createUser, createAdmin, createOrganizer, createEvent, registerUser } = require('./helpers')

useTestDB()

const api = '/api/v1'
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
// Запись выполняется после ответа: ждем, пока в журнале появится нужное число записей
const scans = async (count, query = {}) => {
  const end = Date.now() + 5000
  let rows = []
  while (Date.now() < end) {
    rows = await CheckinScan.find(query).sort({ at: 1, _id: 1 }).lean()
    if (rows.length >= count) return rows
    await sleep(30)
  }
  return rows
}

const setup = async ({ startsIn = -30 * 60e3, durationMs = 3 * 3600e3 } = {}) => {
  const organizer = await createOrganizer()
  const user = await createUser({ name: 'Анна Петрова', email: `anna.petrova${Math.random().toString(36).slice(2, 8)}@test.local` })
  const event = await createEvent({ organizerId: organizer.id, title: 'Конференция', startsAt: new Date(Date.now() + 864e5) })
  const { registration } = await registerUser(event, user)
  const startsAt = new Date(Date.now() + startsIn)
  await Event.update({ startsAt, endsAt: new Date(startsAt.getTime() + durationMs) }, { where: { id: event.id } })
  return { organizer, user, event: await Event.findByPk(event.id), registration }
}
const getTicket = (user, registrationId) => request(app).get(`${api}/registrations/${registrationId}/ticket`).set('Authorization', user.auth)
const checkIn = (user, eventId, token, method) =>
  request(app).post(`${api}/events/${eventId}/check-in`).set('Authorization', user.auth).send({ token, ...(method && { method }) })
const statsOf = (user, eventId) => request(app).get(`${api}/events/${eventId}/check-in/stats`).set('Authorization', user.auth)

describe('Запись в журнал сканов', () => {
  it('впущен: запись admitted с регистрацией, организатором, способом и экземпляром', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    expect((await checkIn(organizer, event.id, token)).status).toBe(200)
    const [row] = await scans(1)
    expect(row).toMatchObject({
      eventId: String(event.id),
      registrationId: String(registration.id),
      scannedBy: String(organizer.id),
      result: 'admitted',
      reason: null,
      method: 'camera',
      instanceId: config.instanceId
    })
    expect(row.at).toBeInstanceOf(Date)
  })

  it('повтор: запись already; ручной ввод: method manual', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    await checkIn(organizer, event.id, token)
    expect((await checkIn(organizer, event.id, token, 'manual')).body.status).toBe('alreadyCheckedIn')
    const rows = await scans(2)
    expect(rows.map((r) => [r.result, r.method])).toEqual([['admitted', 'camera'], ['already', 'manual']])
    expect(rows[1].registrationId).toBe(String(registration.id))
  })

  it('каждый вид отказа записывается с кодом причины', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    const [prefix, data, sig] = token.split('.')

    // подделанная подпись
    await checkIn(organizer, event.id, `${prefix}.${data}.${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`, 'manual')
    // истекший токен
    await checkIn(organizer, event.id, ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: new Date(Date.now() - 60e3) }))
    // билет другого мероприятия
    const other = await createEvent({ organizerId: organizer.id, startsAt: new Date(Date.now() - 60e3) })
    await checkIn(organizer, event.id, ticket.sign({ registrationId: registration.id, eventId: other.id, expiresAt: event.endsAt }))
    // подпись верна, но регистрации нет
    await checkIn(organizer, event.id, ticket.sign({ registrationId: 999999, eventId: event.id, expiresAt: event.endsAt }))
    // отмененная регистрация
    await Registration.update({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'user' }, { where: { id: registration.id } })
    await checkIn(organizer, event.id, token)
    await Registration.update({ status: 'registered', cancelledAt: null, cancelledBy: null }, { where: { id: registration.id } })
    // вне окна: мероприятие закончилось, а участник еще не отмечен
    await Event.update({ startsAt: new Date(Date.now() - 5 * 3600e3), endsAt: new Date(Date.now() - 3600e3) }, { where: { id: event.id } })
    const past = ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: new Date(Date.now() + 3600e3) })
    await checkIn(organizer, event.id, past)
    // мероприятие еще не открыто для отметки
    await Event.update({ startsAt: new Date(Date.now() + 5 * 3600e3), endsAt: new Date(Date.now() + 8 * 3600e3) }, { where: { id: event.id } })
    await checkIn(organizer, event.id, ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: new Date(Date.now() + 8 * 3600e3) }))
    // отмененное мероприятие
    await Event.update({ status: 'cancelled', cancelledAt: new Date() }, { where: { id: event.id } })
    await checkIn(organizer, event.id, ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: new Date(Date.now() + 8 * 3600e3) }))

    const rows = await scans(8)
    expect(rows.map((r) => r.reason)).toEqual([
      'INVALID_SIGNATURE', 'EXPIRED', 'WRONG_EVENT', 'NOT_FOUND', 'CANCELLED', 'OUT_OF_WINDOW', 'OUT_OF_WINDOW', 'CANCELLED'
    ])
    expect(rows.every((r) => r.result === 'rejected')).toBe(true)
    expect(rows[0].method).toBe('manual')
    // подпись не прошла или билет чужой: регистрация не определяется
    expect(rows[0].registrationId).toBeNull()
    expect(rows[2].registrationId).toBeNull()
    expect(rows[4].registrationId).toBe(String(registration.id))
  })

  it('попытка без прав (чужой организатор, участник) в журнал не попадает', async () => {
    const { user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    expect((await checkIn(await createOrganizer(), event.id, token)).status).toBe(403)
    expect((await checkIn(user, event.id, token)).status).toBe(403)
    await sleep(150)
    expect(await CheckinScan.countDocuments()).toBe(0)
  })

  it('в записях нет имени, email и токена билета', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    await checkIn(organizer, event.id, token)
    await checkIn(organizer, event.id, 'EH1.чужой.код')
    const rows = await scans(2)
    const dump = JSON.stringify(rows)
    for (const secret of ['Анна', 'Петрова', 'anna.petrova', '@', token, 'EH1', 'токен']) expect(dump).not.toContain(secret)
    expect(Object.keys(rows[0]).sort()).toEqual(['_id', 'at', 'eventId', 'instanceId', 'method', 'reason', 'registrationId', 'result', 'scannedBy'])
  })

  it('отказ MongoDB не ломает чек-ин и не меняет ответ сканеру', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    const reference = await (async () => {
      // тот же сценарий при работающей MongoDB: ответ на повтор
      const other = await setup()
      const t = (await getTicket(other.user, other.registration.id)).body.token
      await checkIn(other.organizer, other.event.id, t)
      return (await checkIn(other.organizer, other.event.id, t)).body
    })()
    await CheckinScan.deleteMany({})

    await mongo.close()
    const warn = jest.spyOn(require('../src/logger'), 'warn').mockImplementation(() => {})
    const first = await checkIn(organizer, event.id, token)
    expect(first.status).toBe(200)
    expect(first.body.status).toBe('checkedIn')
    expect((await Registration.findByPk(registration.id)).attended).toBe(true)
    const again = await checkIn(organizer, event.id, token)
    expect(again.status).toBe(200)
    expect(Object.keys(again.body).sort()).toEqual(Object.keys(reference).sort())
    expect(again.body.status).toBe('alreadyCheckedIn')
    // отказ тоже возвращается как обычно
    const refused = await checkIn(organizer, event.id, 'не билет')
    expect(refused.status).toBe(422)
    expect(refused.body.error.code).toBe('TICKET_INVALID')
    await sleep(100)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('запись потеряна'))
    warn.mockRestore()
    await mongo.connect()
    expect(await CheckinScan.countDocuments()).toBe(0)
  })

  it('ответ сканеру не ждет MongoDB: запись выполняется после ответа', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const create = jest.spyOn(CheckinScan, 'create').mockImplementation(async (doc) => { await gate; return doc })
    const res = await checkIn(organizer, event.id, token)
    expect(res.status).toBe(200)
    await sleep(50)
    expect(create).toHaveBeenCalledTimes(1)
    release()
    create.mockRestore()
  })

  it('индексы коллекции созданы', async () => {
    await CheckinScan.createIndexes()
    const keys = (await CheckinScan.collection.indexes()).map((i) => JSON.stringify(i.key))
    expect(keys).toContain(JSON.stringify({ eventId: 1, at: -1 }))
    expect(keys).toContain(JSON.stringify({ registrationId: 1 }))
  })

  it('обезличивание аккаунта журнал не затрагивает', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    await checkIn(organizer, event.id, token)
    const before = await scans(1)
    const accountService = require('../src/services/account.service')
    await accountService.deleteSelf(user.id, { password: 'secret123' })
    expect(await CheckinScan.find().lean()).toEqual(before)
  })
})

describe('GET /events/:id/check-in/stats', () => {
  // фиксированные данные: время известно, интервалы 10 минут (UTC)
  const T0 = new Date('2030-01-01T10:00:00Z')
  const at = (minutes) => new Date(T0.getTime() + minutes * 60_000)
  const seed = async (event, organizer, registration) => {
    const base = { eventId: String(event.id), scannedBy: String(organizer.id), instanceId: 'backend-1' }
    await CheckinScan.insertMany([
      { ...base, result: 'admitted', method: 'camera', at: at(1), registrationId: String(registration.id) },
      { ...base, result: 'admitted', method: 'camera', at: at(9) },
      { ...base, result: 'already', method: 'manual', at: at(12), registrationId: String(registration.id) },
      { ...base, result: 'admitted', method: 'manual', at: at(31) },
      { ...base, result: 'rejected', reason: 'EXPIRED', method: 'camera', at: at(32) },
      { ...base, result: 'rejected', reason: 'INVALID_SIGNATURE', method: 'camera', at: at(33) },
      { ...base, result: 'rejected', reason: 'INVALID_SIGNATURE', method: 'manual', at: at(34) },
      // чужое мероприятие в расчет не входит
      { ...base, eventId: '999999', result: 'admitted', method: 'camera', at: at(2) }
    ])
  }

  it('интервалы, счетчики, причины отказов и последние сканы', async () => {
    const { organizer, event, registration } = await setup()
    await seed(event, organizer, registration)
    const res = await statsOf(organizer, event.id)
    expect(res.status).toBe(200)
    expect(res.body.intervalMinutes).toBe(10)
    expect(res.body.totals).toEqual({ admitted: 3, already: 1, rejected: 3, total: 7 })
    expect(res.body.reasons).toEqual([{ reason: 'INVALID_SIGNATURE', count: 2 }, { reason: 'EXPIRED', count: 1 }])
    // 10:00 – 2 (в 10:01 и 10:09), 10:10 – 0, 10:20 – 0, 10:30 – 1; пустые интервалы между ними заполнены
    expect(res.body.intervals).toEqual([
      { start: '2030-01-01T10:00:00.000Z', count: 2 },
      { start: '2030-01-01T10:10:00.000Z', count: 0 },
      { start: '2030-01-01T10:20:00.000Z', count: 0 },
      { start: '2030-01-01T10:30:00.000Z', count: 1 }
    ])
    expect(res.body.recent).toHaveLength(7)
    expect(res.body.recent[0]).toMatchObject({ result: 'rejected', reason: 'INVALID_SIGNATURE', method: 'manual', participant: null })
    expect(new Date(res.body.recent[0].at).getTime()).toBe(at(34).getTime())
    // имя участника подтягивается из PostgreSQL по регистрации; других персональных данных нет
    const already = res.body.recent.find((s) => s.result === 'already')
    expect(already.participant).toEqual({ name: 'Анна Петрова' })
    expect(JSON.stringify(res.body)).not.toContain('anna.petrova')
  })

  it('последние сканы: не больше 20, новые сверху', async () => {
    const { organizer, event } = await setup()
    await CheckinScan.insertMany(Array.from({ length: 25 }, (_, i) => ({
      eventId: String(event.id), scannedBy: String(organizer.id), instanceId: 'b', result: 'admitted', method: 'camera', at: at(i)
    })))
    const res = await statsOf(organizer, event.id)
    expect(res.body.totals.admitted).toBe(25)
    expect(res.body.recent).toHaveLength(20)
    expect(new Date(res.body.recent[0].at).getTime()).toBe(at(24).getTime())
  })

  it('пустой журнал: нули и пустые списки', async () => {
    const { organizer, event } = await setup()
    const res = await statsOf(organizer, event.id)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ totals: { admitted: 0, already: 0, rejected: 0, total: 0 }, reasons: [], intervals: [], recent: [] })
  })

  it('права: организатор мероприятия и администратор – 200, чужой организатор и участник – 403, без входа – 401', async () => {
    const { organizer, user, event } = await setup()
    expect((await statsOf(organizer, event.id)).status).toBe(200)
    expect((await statsOf(await createAdmin(), event.id)).status).toBe(200)
    expect((await statsOf(await createOrganizer(), event.id)).status).toBe(403)
    expect((await statsOf(user, event.id)).status).toBe(403)
    expect((await request(app).get(`${api}/events/${event.id}/check-in/stats`)).status).toBe(401)
  })

  it('неверный id – 422, нет мероприятия – 404', async () => {
    const { organizer } = await setup()
    expect((await statsOf(organizer, 'abc')).status).toBe(422)
    expect((await statsOf(organizer, 999999)).status).toBe(404)
  })

  it('MongoDB недоступна: 503 CHECKIN_LOG_UNAVAILABLE, остальная статистика работает', async () => {
    const { organizer, event } = await setup()
    await mongo.close()
    const res = await statsOf(organizer, event.id)
    expect(res.status).toBe(503)
    expect(res.body.error.code).toBe('CHECKIN_LOG_UNAVAILABLE')
    expect(res.body.error.message).toMatch(/Журнал сканов/)
    const other = await request(app).get(`${api}/events/${event.id}/stats`).set('Authorization', organizer.auth)
    expect(other.status).toBe(200)
    await mongo.connect()
  })
})

describe('Два экземпляра backend', () => {
  it('скан на одном экземпляре виден в статистике, запрошенной с другого', async () => {
    const { organizer, user, event, registration } = await setup()
    const { token } = (await getTicket(user, registration.id)).body
    const saved = config.instanceId
    config.instanceId = 'backend-1'
    await checkIn(organizer, event.id, token)
    await scans(1)
    config.instanceId = 'backend-2'
    await checkIn(organizer, event.id, token)
    await scans(2)
    const res = await statsOf(organizer, event.id)
    config.instanceId = saved
    expect(res.body.totals).toMatchObject({ admitted: 1, already: 1 })
    const rows = await CheckinScan.find().sort({ at: 1, _id: 1 }).lean()
    expect(rows.map((r) => r.instanceId)).toEqual(['backend-1', 'backend-2'])
    expect(checkinLog.RECENT_LIMIT).toBe(20)
  })
})

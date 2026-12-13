const { mongoose } = require('../db/mongo')

const RESULTS = ['admitted', 'already', 'rejected']
const METHODS = ['camera', 'manual']
// Коды отказа в журнале (в API ответа сканеру остаются прежние коды TICKET_*, CHECKIN_* и т.д.)
const REASONS = ['INVALID_SIGNATURE', 'EXPIRED', 'CANCELLED', 'WRONG_EVENT', 'OUT_OF_WINDOW', 'NOT_FOUND']

// Журнал сканов чек-ина – коллекция checkin_scans в MongoDB: одна запись на каждую попытку отметки,
// включая повторы и отказы. Записи только добавляются и не изменяются.
// Источник истины о посещении – PostgreSQL (registrations.attended); журнал хранит историю попыток.
// Персональных данных нет: ни имен, ни email, ни самого токена билета – только числовые идентификаторы
// из PostgreSQL (строками, внешних ключей между базами нет) и служебные поля. Поэтому записи не удаляются
// ни по сроку, ни при обезличивании аккаунта.
const schema = new mongoose.Schema({
  eventId: { type: String, required: true },
  // регистрация, если ее удалось определить по подписанному билету
  registrationId: { type: String, default: null },
  // организатор или администратор, который сканировал
  scannedBy: { type: String, required: true },
  result: { type: String, required: true, enum: RESULTS },
  // код отказа (только для result = rejected)
  reason: { type: String, default: null, enum: [...REASONS, null] },
  method: { type: String, required: true, enum: METHODS },
  // экземпляр backend, принявший запрос
  instanceId: { type: String, required: true, maxlength: 128 },
  at: { type: Date, required: true, default: () => new Date() }
}, { collection: 'checkin_scans', versionKey: false, autoIndex: false })

// График и последние сканы мероприятия
schema.index({ eventId: 1, at: -1 })
// История одной регистрации
schema.index({ registrationId: 1 })

const CheckinScan = mongoose.models.CheckinScan || mongoose.model('CheckinScan', schema)

Object.assign(CheckinScan, { RESULTS, METHODS, REASONS })

module.exports = CheckinScan

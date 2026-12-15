const { mongoose } = require('../db/mongo')

const RESULTS = ['admitted', 'already', 'rejected']
const METHODS = ['camera', 'manual']
const REASONS = ['INVALID_SIGNATURE', 'EXPIRED', 'CANCELLED', 'WRONG_EVENT', 'OUT_OF_WINDOW', 'NOT_FOUND']

const schema = new mongoose.Schema({
  eventId: { type: String, required: true },
  registrationId: { type: String, default: null },
  scannedBy: { type: String, required: true },
  result: { type: String, required: true, enum: RESULTS },
  reason: { type: String, default: null, enum: [...REASONS, null] },
  method: { type: String, required: true, enum: METHODS },
  instanceId: { type: String, required: true, maxlength: 128 },
  at: { type: Date, required: true, default: () => new Date() }
}, { collection: 'checkin_scans', versionKey: false, autoIndex: false })

schema.index({ eventId: 1, at: -1 })
schema.index({ registrationId: 1 })

const CheckinScan = mongoose.models.CheckinScan || mongoose.model('CheckinScan', schema)

Object.assign(CheckinScan, { RESULTS, METHODS, REASONS })

module.exports = CheckinScan

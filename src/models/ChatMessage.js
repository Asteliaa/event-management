const { mongoose } = require('../db/mongo')

const MAX_LENGTH = 500
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/
const DELETED_TEXT = 'Сообщение удалено'

const schema = new mongoose.Schema({
  eventId: { type: String, required: true },
  eventCreatedAt: { type: Date, required: true },
  userId: { type: String, required: true },
  author: { type: String, required: true, maxlength: 80 },
  text: { type: String, required: true, maxlength: MAX_LENGTH },
  clientMsgId: { type: String, match: CLIENT_ID },
  deletedAt: { type: Date, default: null },
  createdAt: { type: Date, required: true, default: () => new Date() }
}, { collection: 'chat_messages', versionKey: false, autoIndex: false })

schema.index({ eventId: 1, eventCreatedAt: 1, createdAt: -1, _id: -1 })
schema.index({ userId: 1, deletedAt: 1 })
schema.index(
  { eventId: 1, userId: 1, clientMsgId: 1 },
  { unique: true, partialFilterExpression: { clientMsgId: { $type: 'string' } }, name: 'client_msg_unique' }
)

schema.methods.toJSON = function toJSON () {
  const out = {
    id: String(this._id),
    event: this.eventId,
    user: this.userId,
    author: this.author,
    text: this.text,
    createdAt: this.createdAt
  }
  if (this.deletedAt) out.deleted = true
  if (this.clientMsgId) out.clientMsgId = this.clientMsgId
  return out
}

const ChatMessage = mongoose.models.ChatMessage || mongoose.model('ChatMessage', schema)

Object.assign(ChatMessage, { MAX_LENGTH, CLIENT_ID, DELETED_TEXT })

module.exports = ChatMessage

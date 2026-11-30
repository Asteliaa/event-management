const { mongoose } = require('../db/mongo');

const MAX_LENGTH = 500;
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const DELETED_TEXT = 'Сообщение удалено';

// Сообщение чата мероприятия – коллекция chat_messages в MongoDB.
// Ссылки на PostgreSQL хранятся строками (bigint id), внешних ключей между базами нет:
// - eventId + eventCreatedAt – мероприятие и момент его создания в PostgreSQL. Пара защищает от повторного
//   использования id: после seed --reset или восстановления старой копии PostgreSQL то же число может означать
//   другое мероприятие, и такие сообщения не показываются, а сверка их удаляет;
// - userId – автор (строка users в PostgreSQL сохраняется и после удаления аккаунта);
// - author – имя на момент отправки, чтобы история не зависела от профиля; при удалении аккаунта стирается;
// - clientMsgId – ключ повторной отправки, который создает клиент: повтор с тем же ключом не создает дубль.
const schema = new mongoose.Schema({
    eventId: { type: String, required: true },
    eventCreatedAt: { type: Date, required: true },
    userId: { type: String, required: true },
    author: { type: String, required: true, maxlength: 80 },
    text: { type: String, required: true, maxlength: MAX_LENGTH },
    clientMsgId: { type: String, match: CLIENT_ID },
    // сообщение удаленного пользователя: автор и текст заменены
    deletedAt: { type: Date, default: null },
    createdAt: { type: Date, required: true, default: () => new Date() }
}, { collection: 'chat_messages', versionKey: false, autoIndex: false });

// История мероприятия: последние сообщения в устойчивом порядке (время, затем _id)
schema.index({ eventId: 1, eventCreatedAt: 1, createdAt: -1, _id: -1 });
// Обезличивание сообщений пользователя
schema.index({ userId: 1, deletedAt: 1 });
// Повторная отправка: один clientMsgId – одно сообщение пользователя в мероприятии
schema.index(
    { eventId: 1, userId: 1, clientMsgId: 1 },
    { unique: true, partialFilterExpression: { clientMsgId: { $type: 'string' } }, name: 'client_msg_unique' }
);

schema.methods.toJSON = function toJSON() {
    const out = {
        id: String(this._id),
        event: this.eventId,
        user: this.userId,
        author: this.author,
        text: this.text,
        createdAt: this.createdAt
    };
    if (this.deletedAt) out.deleted = true;
    if (this.clientMsgId) out.clientMsgId = this.clientMsgId;
    return out;
};

const ChatMessage = mongoose.models.ChatMessage || mongoose.model('ChatMessage', schema);

Object.assign(ChatMessage, { MAX_LENGTH, CLIENT_ID, DELETED_TEXT });

module.exports = ChatMessage;

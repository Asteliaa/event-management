const { Op } = require('sequelize');
const { Event, Registration, User } = require('../models');
const ChatMessage = require('../models/ChatMessage');
const mongo = require('../db/mongo');
const { canManageEvent } = require('./access');
const { isValidId } = require('../utils/id');
const config = require('../config');

// Чат мероприятия хранится в двух базах с четким разделением ответственности:
// - PostgreSQL – единственный источник истины о пользователях, мероприятиях, участии и правах доступа;
// - MongoDB (коллекция chat_messages) – только тексты сообщений.
// Общей транзакции между базами нет. Согласованность обеспечивают:
// 1) права проверяются по PostgreSQL перед каждым входом и каждым сообщением;
// 2) после записи в MongoDB состояние автора и мероприятия проверяется в PostgreSQL еще раз
//    (защита от гонки с удалением аккаунта или мероприятия);
// 3) при выдаче истории сообщения удаленных пользователей обезличиваются по PostgreSQL, даже если MongoDB
//    еще не обработала удаление;
// 4) удаление аккаунта или мероприятия сначала фиксируется в PostgreSQL, затем применяется к MongoDB;
//    если MongoDB недоступна, это делает сверка (reconcile) после восстановления и по расписанию.

const HISTORY_LIMIT = 50;

const log = config.isTest ? () => {} : console.log;

class ChatUnavailableError extends Error {
    constructor(cause) {
        super('Чат временно недоступен');
        this.code = 'CHAT_UNAVAILABLE';
        this.cause = cause;
    }
}

const UNAVAILABLE = { ok: false, error: 'Чат временно недоступен, попробуйте позже', unavailable: true };

// Доступ к чату мероприятия. Проверяется при входе в комнату и заново при каждом сообщении,
// поэтому отмена участия, потеря роли или отмена мероприятия действуют и для уже открытых соединений.
// - Организатор-владелец и администратор: чтение; запись – пока мероприятие не отменено и не завершено.
// - Активный участник (регистрация не отменена): чтение и запись опубликованного незавершенного мероприятия;
//   после отмены или завершения мероприятия – только чтение истории.
// - Отменивший участие, посторонние, гости: доступа нет. Черновик – только владелец и администратор.
const chatAccess = async (user, eventId) => {
    const event = await Event.findByPk(eventId, {
        attributes: ['id', 'title', 'status', 'organizerId', 'startsAt', 'endsAt', 'createdAt']
    });
    if (!event) return { allowed: false, error: 'Мероприятие не найдено' };
    // после завершения и после отмены история доступна только для чтения – всем, включая организатора
    const open = event.phase !== 'finished';
    if (canManageEvent(user, event)) {
        return { allowed: true, canWrite: event.status !== 'cancelled' && open, event };
    }
    if (event.status === 'draft') return { allowed: false, error: 'Мероприятие не найдено' };
    const active = await Registration.count({
        where: { eventId, userId: user.id, status: { [Op.ne]: 'cancelled' } }
    });
    if (!active) return { allowed: false, error: 'Чат доступен участникам мероприятия' };
    return { allowed: true, canWrite: event.status === 'published' && open, event };
};

// Ключ мероприятия в MongoDB: id и момент создания строки в PostgreSQL
const eventKey = (event) => ({ eventId: String(event.id), eventCreatedAt: event.createdAt });

const ensureAvailable = () => {
    if (!mongo.isAvailable()) throw new ChatUnavailableError();
};

// Запрос к MongoDB: любой сбой драйвера превращается в «чат недоступен»
const guarded = async (fn) => {
    ensureAvailable();
    try {
        return await fn();
    } catch (err) {
        if (err instanceof ChatUnavailableError) throw err;
        if (err && err.code === 11000) throw err;     // нарушение уникальности обрабатывает вызывающий
        throw new ChatUnavailableError(err);
    }
};

const deletedUserIds = async (userIds) => {
    const ids = [...new Set(userIds)].filter(isValidId);
    if (!ids.length) return new Set();
    const rows = await User.findAll({ where: { id: ids, status: 'deleted' }, attributes: ['id'] });
    return new Set(rows.map((u) => String(u.id)));
};

// JSON сообщений для клиента: авторы, удаленные в PostgreSQL, обезличиваются при выдаче
const present = async (messages) => {
    const deleted = await deletedUserIds(messages.filter((m) => !m.deletedAt).map((m) => m.userId));
    return messages.map((m) => {
        const json = m.toJSON();
        if (!m.deletedAt && deleted.has(m.userId)) {
            Object.assign(json, { author: User.DELETED_NAME, text: ChatMessage.DELETED_TEXT, deleted: true });
            delete json.clientMsgId;
        }
        return json;
    });
};

// Последние сообщения мероприятия от старых к новым. Порядок устойчив: время создания, затем _id
const history = async (event, limit = HISTORY_LIMIT) => {
    const last = await guarded(() => ChatMessage.find(eventKey(event))
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit));
    return present(last.reverse());
};

const reused = { ok: false, error: 'Этот clientMsgId уже использован для другого сообщения', code: 'CLIENT_MSG_ID_REUSED' };

// Повтор отправки: тот же текст – возвращается уже сохраненное сообщение, другой текст – ошибка
const resolveDuplicate = async (existing, text) => {
    if (existing.text !== text || existing.deletedAt) return reused;
    const [message] = await present([existing]);
    return { ok: true, message, duplicate: true };
};

// После записи в MongoDB: не удалили ли автора или мероприятие, пока сообщение сохранялось
const verifyAfterWrite = async (doc, event) => {
    const [user, current] = await Promise.all([
        User.findByPk(doc.userId, { attributes: ['id', 'status'] }),
        Event.findByPk(event.id, { attributes: ['id', 'createdAt'] })
    ]);
    if (!current || current.createdAt.getTime() !== event.createdAt.getTime()) {
        await ChatMessage.deleteOne({ _id: doc._id });
        return { ok: false, error: 'Мероприятие не найдено', revoked: true };
    }
    if (!user || user.status === 'deleted') {
        await anonymizeUser(doc.userId);
        return { ok: false, error: 'Аккаунт удален', revoked: true };
    }
    return null;
};

// Сохранение сообщения. Права (access) уже проверены вызывающим по PostgreSQL.
// text – уже очищенный и проверенный текст; clientMsgId – необязательный ключ повторной отправки
const send = async (user, event, { text, clientMsgId }) => {
    if (clientMsgId !== undefined && clientMsgId !== null
        && (typeof clientMsgId !== 'string' || !ChatMessage.CLIENT_ID.test(clientMsgId))) {
        return { ok: false, error: 'Некорректный clientMsgId', code: 'INVALID_CLIENT_MSG_ID' };
    }
    const key = { ...eventKey(event), userId: String(user.id) };
    try {
        if (clientMsgId) {
            const existing = await guarded(() => ChatMessage.findOne({ ...key, clientMsgId }));
            if (existing) return resolveDuplicate(existing, text);
        }
        let doc;
        try {
            doc = await guarded(() => ChatMessage.create({
                ...key, author: user.name, text, ...(clientMsgId && { clientMsgId })
            }));
        } catch (err) {
            if (err && err.code === 11000 && clientMsgId) {
                // одновременный повтор с тем же ключом: сообщение уже сохранил параллельный запрос
                const existing = await guarded(() => ChatMessage.findOne({ ...key, clientMsgId }));
                if (existing) return resolveDuplicate(existing, text);
            }
            throw err;
        }
        const revoked = await verifyAfterWrite(doc, event);
        if (revoked) return revoked;
        return { ok: true, message: doc.toJSON() };
    } catch (err) {
        if (err instanceof ChatUnavailableError) return UNAVAILABLE;
        throw err;
    }
};

// --- удаление данных ---

// Обезличивание всех сообщений пользователя (удаление аккаунта). Повторный вызов ничего не меняет
const anonymizeUser = async (userId) => {
    const res = await guarded(() => ChatMessage.updateMany(
        { userId: String(userId), deletedAt: null },
        { $set: { author: User.DELETED_NAME, text: ChatMessage.DELETED_TEXT, deletedAt: new Date() }, $unset: { clientMsgId: '' } }
    ));
    return res.modifiedCount;
};

// Удаление сообщений удаленных мероприятий (черновики)
const removeEvents = async (eventIds) => {
    const ids = eventIds.map(String);
    if (!ids.length) return 0;
    const res = await guarded(() => ChatMessage.deleteMany({ eventId: { $in: ids } }));
    return res.deletedCount;
};

// Применить удаление к MongoDB после фиксации в PostgreSQL. Ошибка не прерывает операцию пользователя:
// данные будут обработаны сверкой после восстановления MongoDB
const afterCommit = async (label, fn) => {
    try {
        return await fn();
    } catch (err) {
        log(`Чат: ${label} отложено до сверки (${err.message})`);
        return null;
    }
};

const afterAccountDeleted = (userId) => afterCommit('обезличивание сообщений', () => anonymizeUser(userId));
const afterEventsDeleted = (eventIds) => afterCommit('удаление сообщений мероприятий', () => removeEvents(eventIds));

// --- сверка MongoDB с PostgreSQL ---
// 1) сообщения мероприятий, которых нет в PostgreSQL (или id принадлежит другому, позже созданному мероприятию), удаляются;
// 2) сообщения пользователей, удаленных в PostgreSQL, обезличиваются.
// Идемпотентна: повторный запуск без новых удалений ничего не меняет. Запускается при каждом
// (пере)подключении к MongoDB, по расписанию и вручную: npm run chat:reconcile
const CHUNK = 500;
let reconciling = null;

const chunks = (list) => {
    const out = [];
    for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
    return out;
};

const runReconcile = async () => {
    let removed = 0;
    let anonymized = 0;

    const pairs = await guarded(() => ChatMessage.aggregate([
        { $group: { _id: { eventId: '$eventId', eventCreatedAt: '$eventCreatedAt' } } }
    ]));
    for (const part of chunks(pairs.map((p) => p._id))) {
        const ids = [...new Set(part.map((p) => p.eventId))].filter(isValidId);
        const events = ids.length ? await Event.findAll({ where: { id: ids }, attributes: ['id', 'createdAt'] }) : [];
        const created = new Map(events.map((e) => [String(e.id), e.createdAt.getTime()]));
        const stale = part.filter((p) => created.get(p.eventId) !== new Date(p.eventCreatedAt).getTime());
        if (stale.length) {
            const res = await guarded(() => ChatMessage.deleteMany({
                $or: stale.map((p) => ({ eventId: p.eventId, eventCreatedAt: p.eventCreatedAt }))
            }));
            removed += res.deletedCount;
        }
    }

    const userIds = await guarded(() => ChatMessage.distinct('userId', { deletedAt: null }));
    for (const part of chunks(userIds)) {
        for (const id of await deletedUserIds(part)) anonymized += await anonymizeUser(id);
    }
    if (removed || anonymized) log(`Сверка чата: удалено ${removed}, обезличено ${anonymized}`);
    return { removed, anonymized };
};

// Одновременно выполняется не больше одной сверки; вызов во время работы ждет ее результат
const reconcile = () => {
    if (!reconciling) reconciling = runReconcile().finally(() => { reconciling = null; });
    return reconciling;
};

module.exports = {
    chatAccess, history, send, anonymizeUser, removeEvents, afterAccountDeleted, afterEventsDeleted, reconcile,
    ChatUnavailableError, UNAVAILABLE, HISTORY_LIMIT
};

const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const redis = require('../db/redis');
const chat = require('../services/chat.service');
const ChatMessage = require('../models/ChatMessage');
const mongo = require('../db/mongo');
const config = require('../config');
const socketAuth = require('./auth');
const { isValidId } = require('../utils/id');
const notify = require('./notify');
const qrLogin = require('../services/qr-login.service');

const { rooms } = notify;

// Не больше 5 сообщений чата за 5 секунд с одного соединения
const RATE_LIMIT = { count: 5, windowMs: 5000 };

const log = config.isTest ? () => {} : console.log;

// Подтверждение (acknowledgement): клиент может не передать функцию обратного вызова
const reply = (ack, data) => {
    if (typeof ack === 'function') ack(data);
};

// Пользователи без повторов (у одного пользователя может быть открыто несколько вкладок)
function uniqueUsers(sockets, exceptSocketId) {
    const users = new Map();
    for (const s of sockets) {
        // гости входа по QR-коду (без пользователя) в списки не попадают
        if (s.id !== exceptSocketId && s.data.user) users.set(s.data.user.id, s.data.user);
    }
    return [...users.values()];
}

// Сокеты комнаты (или все сокеты) со всех экземпляров backend.
// С адаптером Redis запрос идет ко всем экземплярам; если Redis недоступен или не ответил вовремя,
// используются только сокеты этого экземпляра: чат и «онлайн» продолжают работать локально
async function fetchSockets(io, room) {
    const local = () => (room ? io.local.in(room) : io.local).fetchSockets();
    if (io.cluster && !io.cluster.isReady()) return local();
    try {
        return await (room ? io.in(room) : io).fetchSockets();
    } catch {
        return local();
    }
}

async function roomMembers(io, room, exceptSocketId) {
    return uniqueUsers(await fetchSockets(io, room), exceptSocketId);
}

// Список пользователей онлайн рассылается всем клиентам (всех экземпляров)
async function broadcastOnline(io) {
    io.emit('users:online', uniqueUsers(await fetchSockets(io)));
}

function isRateLimited(socket) {
    const now = Date.now();
    const recent = (socket.data.sent || []).filter((t) => now - t < RATE_LIMIT.windowMs);
    const limited = recent.length >= RATE_LIMIT.count;
    if (!limited) recent.push(now);
    socket.data.sent = recent;
    return limited;
}

// Выход из комнаты мероприятия с уведомлением остальных участников
async function leaveEventRoom(io, socket, eventId) {
    const room = rooms.event(eventId);
    if (!socket.rooms.has(room)) return;
    socket.leave(room);
    io.to(room).emit('room:left', {
        eventId,
        user: socket.data.user,
        members: await roomMembers(io, room)
    });
}

function onConnection(io, socket) {
    const { user } = socket.data;
    const personal = rooms.user(user.id);
    log(`Socket подключен: ${socket.id} (${user.email})`);
    // какой экземпляр backend обслуживает это соединение (для проверки балансировки)
    socket.emit('server:instance', { instance: config.instanceId });

    // Уведомление о подключении получают все, кроме самого пользователя, и только если это его первая вкладка
    // (вкладки ищутся на всех экземплярах). Обработчики событий ниже регистрируются сразу, не дожидаясь проверки
    (async () => {
        const firstTab = (await fetchSockets(io, personal)).length === 0;
        socket.join(personal);
        if (user.role === 'admin') socket.join(rooms.admins);
        if (firstTab) socket.broadcast.emit('user:connected', user);
        await broadcastOnline(io);
    })().catch(() => {});

    // Вход в комнату мероприятия: права проверяются по PostgreSQL (участник, организатор, администратор);
    // ответ содержит историю чата из MongoDB, список участников и признак «только чтение».
    // Если MongoDB недоступна, вход выполняется, но истории нет и ответ содержит unavailable: true –
    // клиент показывает, что чат временно недоступен, и входит заново по событию chat:status
    socket.on('event:join', async ({ eventId } = {}, ack) => {
        try {
            if (!isValidId(eventId)) {
                return reply(ack, { ok: false, error: 'Некорректный id мероприятия' });
            }
            const access = await chat.chatAccess(user, eventId);
            if (!access.allowed) {
                return reply(ack, { ok: false, error: access.error });
            }
            const { event } = access;

            const room = rooms.event(eventId);
            // повторный вход и вход из второй вкладки того же пользователя не объявляются
            const alreadyPresent = (await roomMembers(io, room)).some((m) => m.id === user.id);
            socket.join(room);
            const loadHistory = chat.history(event).catch((err) => {
                if (err instanceof chat.ChatUnavailableError) return null;
                throw err;
            });
            const [history, members] = await Promise.all([loadHistory, roomMembers(io, room)]);
            // Остальным участникам комнаты (без отправителя)
            if (!alreadyPresent) socket.to(room).emit('room:joined', { eventId, user, members });
            reply(ack, {
                ok: true,
                event: { id: String(event.id), title: event.title },
                readOnly: !access.canWrite,
                history: history || [],
                ...(history === null && { unavailable: true }),
                members
            });
        } catch {
            reply(ack, { ok: false, error: 'Ошибка сервера' });
        }
    });

    socket.on('event:leave', async ({ eventId } = {}, ack) => {
        await leaveEventRoom(io, socket, eventId);
        reply(ack, { ok: true });
    });

    // Сообщение в чат мероприятия: проверка прав по PostgreSQL, сохранение в MongoDB, рассылка в комнату.
    // clientMsgId (необязательный) – ключ повторной отправки: повтор с тем же ключом и текстом возвращает
    // уже сохраненное сообщение и не рассылается повторно
    socket.on('chat:message', async ({ eventId, text, clientMsgId } = {}, ack) => {
        const room = rooms.event(eventId);
        const clean = typeof text === 'string' ? text.trim() : '';

        if (!socket.rooms.has(room)) {
            return reply(ack, { ok: false, error: 'Сначала откройте чат мероприятия' });
        }
        if (!clean) {
            return reply(ack, { ok: false, error: 'Пустое сообщение' });
        }
        if (clean.length > ChatMessage.MAX_LENGTH) {
            return reply(ack, { ok: false, error: `Сообщение длиннее ${ChatMessage.MAX_LENGTH} символов` });
        }
        if (isRateLimited(socket)) {
            return reply(ack, { ok: false, error: 'Слишком много сообщений, подождите несколько секунд' });
        }

        try {
            // права проверяются заново: участие могли отменить, мероприятие – отменить, роль – отозвать
            const access = await chat.chatAccess(user, eventId);
            if (!access.allowed) {
                await leaveEventRoom(io, socket, String(eventId));
                return reply(ack, { ok: false, error: access.error, revoked: true });
            }
            if (!access.canWrite) {
                return reply(ack, { ok: false, error: 'Чат доступен только для чтения', readOnly: true });
            }
            const result = await chat.send(user, access.event, { text: clean, clientMsgId });
            if (result.revoked) await leaveEventRoom(io, socket, String(eventId));
            // Отправитель получает сообщение в подтверждении, остальные – событием (повтор не рассылается)
            if (result.ok && !result.duplicate) socket.to(room).emit('chat:message', result.message);
            reply(ack, result);
        } catch {
            reply(ack, { ok: false, error: 'Не удалось сохранить сообщение' });
        }
    });

    // Индикатор «печатает»: передается только признак набора, без текста.
    // volatile – событие можно потерять, если клиент не готов его принять (не копится в буфере)
    socket.on('chat:typing', ({ eventId, isTyping } = {}) => {
        const room = rooms.event(eventId);
        if (!socket.rooms.has(room)) return;
        socket.to(room).volatile.emit('chat:typing', { eventId, user, isTyping: Boolean(isTyping) });
    });

    // Перед отключением сокет еще состоит в комнатах: сообщаем участникам чатов, что он вышел
    socket.on('disconnecting', async () => {
        // Копия списка: после первого await сокет уже выйдет из комнат
        const eventRooms = [...socket.rooms].filter((room) => room.startsWith('event:'));
        for (const room of eventRooms) {
            io.to(room).emit('room:left', {
                eventId: room.slice('event:'.length),
                user,
                members: await roomMembers(io, room, socket.id)
            });
        }
    });

    socket.on('disconnect', async (reason) => {
        log(`Socket отключен: ${socket.id} (${user.email}), причина: ${reason}`);
        try {
            // Пользователь ушел, если у него не осталось открытых вкладок ни на одном экземпляре
            if ((await fetchSockets(io, personal)).length === 0) io.emit('user:disconnected', user);
            await broadcastOnline(io);
        } catch {
            // сервер закрывается: рассылать некому
        }
    });
}

// Создает сервер Socket.IO поверх HTTP-сервера Express.
// Если задан REDIS_URL (или переданы клиенты options.redis – так тесты запускают два экземпляра в одном процессе),
// подключается адаптер Redis: события, комнаты и fetchSockets общие для всех экземпляров backend
function createSocketServer(httpServer, options = {}) {
    const io = new Server(httpServer, {
        cors: { origin: config.clientUrl },
        maxHttpBufferSize: 1e5 // пакет больше 100 КБ разрывает соединение
    });
    const clients = options.redis || (redis.start() ? redis.clients() : null);
    if (clients) {
        io.adapter(createAdapter(redis.safePublisher(clients.pub), clients.sub, { requestsTimeout: 2000 }));
        io.cluster = { isReady: () => clients.pub.isReady && clients.sub.isReady };
    }

    io.use(socketAuth);
    io.on('connection', (socket) => {
        // гость входа по QR-коду ждет подтверждения в комнате сессии и отключается после ее истечения
        if (socket.data.qrSession) {
            socket.join(qrLogin.room(socket.data.qrSession));
            const timer = setTimeout(() => socket.disconnect(true), (config.qrLogin.ttlSec + 5) * 1000);
            timer.unref();
            socket.on('disconnect', () => clearTimeout(timer));
            return;
        }
        onConnection(io, socket);
        // клиент, подключившийся при недоступной MongoDB, сразу узнает, почему чат не работает
        if (!mongo.isAvailable()) socket.emit('chat:status', { available: false });
    });
    notify.setIO(io);
    // смена доступности MongoDB: клиенты показывают или скрывают «чат временно недоступен»
    // и после восстановления заново входят в комнаты, чтобы получить историю
    // Состояние MongoDB у каждого экземпляра свое, поэтому событие получают только его клиенты
    const unsubscribe = mongo.onStatus((available) => io.local.emit('chat:status', { available }));
    const close = io.close.bind(io);
    io.close = (fn) => {
        unsubscribe();
        return close(fn);
    };
    return io;
}

module.exports = createSocketServer;

// Чат мероприятий в MongoDB: повторная отправка (clientMsgId), устойчивый порядок истории,
// недоступность MongoDB, удаление аккаунта и мероприятия, сверка с PostgreSQL
const { useTestDB, createUser, createAdmin, createOrganizer, registerUser, createEvent } = require('./helpers');
const http = require('http');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const app = require('../src/app');
const createSocketServer = require('../src/socket');
const mongo = require('../src/db/mongo');
const ChatMessage = require('../src/models/ChatMessage');
const chat = require('../src/services/chat.service');
const accountService = require('../src/services/account.service');
const { sequelize, User } = require('../src/models');

useTestDB();

let io;
let url;
let clients = [];

beforeAll(async () => {
    const server = http.createServer(app);
    io = createSocketServer(server);
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://localhost:${server.address().port}`;
});

afterEach(() => {
    jest.restoreAllMocks();
    clients.forEach((c) => c.close());
    clients = [];
});

afterAll(() => io.close());

const connectAs = (user) => new Promise((resolve, reject) => {
    const socket = Client(url, { auth: { token: user.auth.slice('Bearer '.length) }, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
});
const waitFor = (socket, name) => new Promise((resolve) => socket.once(name, resolve));
const join = (socket, event) => socket.emitWithAck('event:join', { eventId: event.id });
const say = (socket, event, text, clientMsgId) => socket.emitWithAck('chat:message', { eventId: event.id, text, clientMsgId });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Мероприятие с двумя участниками, оба в комнате чата
const room = async () => {
    const event = await createEvent({ title: 'Вебинар' });
    const anna = await createUser({ name: 'Анна' });
    const ivan = await createUser({ name: 'Иван' });
    await registerUser(event, anna);
    await registerUser(event, ivan);
    const a = await connectAs(anna);
    const i = await connectAs(ivan);
    await join(a, event);
    await join(i, event);
    return { event, anna, ivan, a, i };
};

// чат хранится только в MongoDB: в PostgreSQL таблицы messages нет (миграция 20261201000001)
const messagesTableExists = async () => {
    const [{ exists }] = await sequelize.query("SELECT to_regclass('public.messages') IS NOT NULL AS exists", { type: 'SELECT' });
    return exists;
};

describe('Хранение в MongoDB', () => {
    it('документ хранит id из PostgreSQL строками и ключ мероприятия; в PostgreSQL сообщения не пишутся', async () => {
        const { event, anna, a } = await room();
        const ack = await say(a, event, 'Привет', 'msg-00000001');
        expect(ack).toMatchObject({ ok: true, message: { event: event.id, user: anna.id, author: 'Анна', text: 'Привет', clientMsgId: 'msg-00000001' } });
        expect(ack.message.id).toMatch(/^[0-9a-f]{24}$/);
        const [doc] = await ChatMessage.find().lean();
        expect(doc).toMatchObject({ eventId: event.id, userId: anna.id, author: 'Анна', text: 'Привет', deletedAt: null });
        expect(doc.eventCreatedAt.getTime()).toBe(event.createdAt.getTime());
        expect(await messagesTableExists()).toBe(false);
    });

    it('устойчивый порядок истории: при одинаковом времени – порядок вставки; в истории последние 50', async () => {
        const { event, anna } = await room();
        const key = { eventId: String(event.id), eventCreatedAt: event.createdAt, userId: String(anna.id), author: 'Анна' };
        const same = new Date(Date.now() - 60e3);
        // одинаковое время создания: порядок задает _id
        await ChatMessage.create({ ...key, text: 'первое', createdAt: same });
        await ChatMessage.create({ ...key, text: 'второе', createdAt: same });
        await ChatMessage.create({ ...key, text: 'третье', createdAt: same });
        const reader = await connectAs(anna);
        expect((await join(reader, event)).history.map((m) => m.text)).toEqual(['первое', 'второе', 'третье']);
        // повторное чтение дает тот же порядок
        expect((await join(reader, event)).history.map((m) => m.text)).toEqual(['первое', 'второе', 'третье']);

        const base = Date.now();
        await ChatMessage.insertMany(Array.from({ length: 55 }, (_, n) => ({ ...key, text: `#${n}`, createdAt: new Date(base + n) })));
        const { history } = await join(reader, event);
        expect(history).toHaveLength(chat.HISTORY_LIMIT);
        expect(history[0].text).toBe('#5');
        expect(history.at(-1).text).toBe('#54');
    });
});

describe('Повторная отправка (clientMsgId)', () => {
    it('повтор с тем же ключом и текстом: возвращается то же сообщение, второй раз не рассылается', async () => {
        const { event, a, i } = await room();
        const received = [];
        i.on('chat:message', (m) => received.push(m.id));
        const first = await say(a, event, 'Привет', 'retry-0000001');
        const second = await say(a, event, 'Привет', 'retry-0000001');
        expect(first).toMatchObject({ ok: true });
        expect(first.duplicate).toBeUndefined();
        expect(second).toMatchObject({ ok: true, duplicate: true, message: { id: first.message.id, text: 'Привет' } });
        await pause(100);
        expect(received).toEqual([first.message.id]);
        expect(await ChatMessage.countDocuments()).toBe(1);
    });

    it('тот же ключ с другим текстом отклоняется, сохраненное сообщение не меняется', async () => {
        const { event, a } = await room();
        await say(a, event, 'Первый текст', 'retry-0000002');
        expect(await say(a, event, 'Другой текст', 'retry-0000002'))
            .toMatchObject({ ok: false, code: 'CLIENT_MSG_ID_REUSED' });
        const docs = await ChatMessage.find();
        expect(docs.map((d) => d.text)).toEqual(['Первый текст']);
    });

    it('одновременные повторы из двух вкладок сохраняют одно сообщение', async () => {
        const { event, anna } = await room();
        const tab1 = await connectAs(anna);
        const tab2 = await connectAs(anna);
        await join(tab1, event);
        await join(tab2, event);
        const results = await Promise.all([say(tab1, event, 'Одновременно', 'retry-0000003'), say(tab2, event, 'Одновременно', 'retry-0000003')]);
        expect(results.every((r) => r.ok)).toBe(true);
        expect(results[0].message.id).toBe(results[1].message.id);
        expect(results.filter((r) => r.duplicate)).toHaveLength(1);
        expect(await ChatMessage.countDocuments()).toBe(1);
    });

    it('без clientMsgId одинаковые сообщения сохраняются все; ключ действует в пределах пользователя', async () => {
        const { event, a, i } = await room();
        for (let n = 0; n < 3; n += 1) expect(await say(a, event, 'Ок')).toMatchObject({ ok: true });
        // тот же ключ у другого пользователя – другое сообщение
        expect(await say(a, event, 'Мой', 'shared-key-01')).toMatchObject({ ok: true });
        expect(await say(i, event, 'Мой', 'shared-key-01')).toMatchObject({ ok: true });
        expect(await ChatMessage.countDocuments()).toBe(5);
    });

    it('некорректный clientMsgId отклоняется без записи', async () => {
        const { event, a } = await room();
        for (const bad of ['short', 'с пробелом и кириллицей', 'x'.repeat(65), 42, { $gt: '' }]) {
            expect(await say(a, event, 'Текст', bad)).toMatchObject({ ok: false, code: 'INVALID_CLIENT_MSG_ID' });
        }
        expect(await ChatMessage.countDocuments()).toBe(0);
    });
});

describe('Недоступность MongoDB', () => {
    it('чат сообщает о недоступности, остальное приложение работает; после восстановления чат снова пишет', async () => {
        const { event, a, i } = await room();
        await say(a, event, 'До сбоя');

        const down = waitFor(i, 'chat:status');
        await mongo.close();
        expect(await down).toEqual({ available: false });

        // вход: права проверены по PostgreSQL, истории нет, признак недоступности
        expect(await join(i, event)).toMatchObject({ ok: true, unavailable: true, history: [] });
        expect(await say(a, event, 'Во время сбоя')).toMatchObject({ ok: false, unavailable: true });
        // посторонний по-прежнему не входит: проверка прав не зависит от MongoDB
        expect(await join(await connectAs(await createUser()), event)).toMatchObject({ ok: false });

        // REST API и проверка готовности работают
        expect((await request(app).get('/api/v1/events')).status).toBe(200);
        const health = await request(app).get('/api/v1/ready');
        expect(health.status).toBe(200);
        expect(health.body).toMatchObject({ status: 'degraded', db: 'up', mongo: 'down', redis: 'disabled' });

        const up = waitFor(i, 'chat:status');
        await mongo.connect();
        expect(await up).toEqual({ available: true });
        expect((await request(app).get('/api/v1/ready')).body).toMatchObject({ status: 'ok', mongo: 'up' });
        expect((await join(i, event)).history.map((m) => m.text)).toEqual(['До сбоя']);
        expect(await say(a, event, 'После сбоя')).toMatchObject({ ok: true });
        // таблицы messages в PostgreSQL нет: запасного хранилища чата не существует
        expect(await messagesTableExists()).toBe(false);
    });

    it('новое подключение при недоступной MongoDB сразу получает chat:status', async () => {
        await mongo.close();
        const user = await createUser();
        const socket = Client(url, { auth: { token: user.auth.slice('Bearer '.length) }, transports: ['websocket'], reconnection: false, forceNew: true });
        clients.push(socket);
        expect(await waitFor(socket, 'chat:status')).toEqual({ available: false });
    });
});

describe('Удаление аккаунта', () => {
    it('сообщения обезличиваются: имя автора и текст стираются, ключ повтора удаляется', async () => {
        const { event, ivan, a, i } = await room();
        await say(i, event, 'Звоните +375 29 000-00-00', 'ivan-msg-0001');
        await say(a, event, 'Спасибо');
        expect((await request(app).delete('/api/v1/auth/me').set('Authorization', ivan.auth).send({ password: 'secret123' })).status).toBe(204);

        const doc = await ChatMessage.findOne({ userId: String(ivan.id) }).lean();
        expect(doc).toMatchObject({ author: User.DELETED_NAME, text: 'Сообщение удалено' });
        expect(doc.deletedAt).toBeInstanceOf(Date);
        expect(doc.clientMsgId).toBeUndefined();
        expect(await ChatMessage.countDocuments({ $or: [{ author: 'Иван' }, { text: /375/ }] })).toBe(0);

        const { history } = await join(a, event);
        expect(history.map((m) => [m.author, m.text, Boolean(m.deleted)])).toEqual([
            [User.DELETED_NAME, 'Сообщение удалено', true],
            ['Анна', 'Спасибо', false]
        ]);
    });

    it('MongoDB недоступна при удалении: история все равно обезличена, сверка после восстановления дописывает', async () => {
        const { event, ivan, a, i } = await room();
        await say(i, event, 'Мой email ivan@example.com');
        await mongo.close();
        expect((await request(app).delete('/api/v1/auth/me').set('Authorization', ivan.auth).send({ password: 'secret123' })).status).toBe(204);
        // PostgreSQL зафиксировал удаление
        expect((await User.findByPk(ivan.id)).status).toBe('deleted');

        // MongoDB восстановилась, сверка еще не прошла: в документе прежние данные, но при выдаче они скрыты
        await mongo.connect();
        expect(await ChatMessage.countDocuments({ author: 'Иван' })).toBe(1);
        const { history } = await join(a, event);
        expect(history[0]).toMatchObject({ author: User.DELETED_NAME, text: 'Сообщение удалено', deleted: true });

        expect(await chat.reconcile()).toEqual({ removed: 0, anonymized: 1 });
        expect(await ChatMessage.countDocuments({ author: 'Иван' })).toBe(0);
        // повторная сверка ничего не меняет
        expect(await chat.reconcile()).toEqual({ removed: 0, anonymized: 0 });
    });

    it('отправка одновременно с удалением: сообщение, записанное после удаления, обезличивается и не рассылается', async () => {
        const { event, ivan, i, a } = await room();
        const admin = await createAdmin();
        let othersGot = false;
        a.on('chat:message', () => { othersGot = true; });
        // удаление фиксируется между проверкой прав и записью в MongoDB
        const create = ChatMessage.create.bind(ChatMessage);
        jest.spyOn(ChatMessage, 'create').mockImplementationOnce(async (...args) => {
            await accountService.deleteByAdmin(ivan.id, admin);
            return create(...args);
        });
        // удаление аккаунта разрывает соединение, поэтому подтверждение может не прийти
        const ack = await say(i, event, 'Секрет: 1234').catch(() => ({ disconnected: true }));
        expect(ack.ok).not.toBe(true);
        for (let n = 0; n < 50 && !(await ChatMessage.countDocuments({ deletedAt: { $ne: null } })); n += 1) await pause(20);
        await pause(100);
        expect(othersGot).toBe(false);
        const docs = await ChatMessage.find({ userId: String(ivan.id) }).lean();
        expect(docs).toHaveLength(1);
        expect(docs[0]).toMatchObject({ author: User.DELETED_NAME, text: 'Сообщение удалено' });
    });
});

describe('Удаление мероприятия и сверка', () => {
    it('черновик удален при недоступной MongoDB: сообщения удаляет сверка после восстановления', async () => {
        const organizer = await createOrganizer();
        const draft = await createEvent({ organizerId: organizer.id, status: 'draft' });
        const o = await connectAs(organizer);
        await join(o, draft);
        await say(o, draft, 'Заметка в черновике');
        await mongo.close();
        expect((await request(app).delete(`/api/v1/events/${draft.id}`).set('Authorization', organizer.auth)).status).toBe(204);
        await mongo.connect();
        expect(await ChatMessage.countDocuments()).toBe(1);
        expect(await chat.reconcile()).toEqual({ removed: 1, anonymized: 0 });
        expect(await chat.reconcile()).toEqual({ removed: 0, anonymized: 0 });
        expect(await ChatMessage.countDocuments()).toBe(0);
    });

    it('удаление аккаунта организатора удаляет сообщения его черновиков', async () => {
        const organizer = await createOrganizer();
        const draft = await createEvent({ organizerId: organizer.id, status: 'draft' });
        const o = await connectAs(organizer);
        await join(o, draft);
        await say(o, draft, 'Черновик');
        expect((await request(app).delete('/api/v1/auth/me').set('Authorization', organizer.auth).send({ password: 'secret123' })).status).toBe(204);
        expect(await ChatMessage.countDocuments()).toBe(0);
    });

    it('после очистки PostgreSQL (как seed --reset) id совпадают, но старые сообщения не появляются у нового мероприятия', async () => {
        const { event } = await room();
        await ChatMessage.create({ eventId: String(event.id), eventCreatedAt: event.createdAt, userId: '1', author: 'Старый автор', text: 'Старое сообщение' });
        await sequelize.query('TRUNCATE announcements, waitlist_answers, waitlist_entries, registration_answers, registration_questions, password_reset_tokens, notifications, favorites, reminders, registrations, events, categories, users RESTART IDENTITY CASCADE');
        await pause(5);
        const organizer = await createOrganizer();
        const fresh = await createEvent({ organizerId: organizer.id });
        expect(fresh.id).toBe(event.id);
        const o = await connectAs(organizer);
        expect((await join(o, fresh)).history).toEqual([]);
        expect(await chat.reconcile()).toEqual({ removed: 1, anonymized: 0 });
        expect(await chat.reconcile()).toEqual({ removed: 0, anonymized: 0 });
    });
});

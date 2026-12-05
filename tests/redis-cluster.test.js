// Два экземпляра backend с общим Redis (адаптер Socket.IO): чат, «онлайн» и события между экземплярами.
// Нужен TEST_REDIS_URL (например, redis://127.0.0.1:6379); без него набор пропускается, остальные тесты Redis не требуют
const http = require('http');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const { createClient } = require('redis');
const { useTestDB, createUser, createAdmin, createEvent, registerUser } = require('./helpers');
const app = require('../src/app');
const createSocketServer = require('../src/socket');
const redis = require('../src/db/redis');
const notify = require('../src/socket/notify');

const REDIS_URL = process.env.TEST_REDIS_URL;
const describeRedis = REDIS_URL ? describe : describe.skip;

useTestDB();

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const until = async (check, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (await check()) return true;
        await sleep(50);
    }
    throw new Error('Условие не выполнилось вовремя');
};

// «Экземпляр» backend: свой HTTP-сервер, свой Socket.IO и свои соединения с Redis
const startInstance = async () => {
    const clients = redis.createClients(REDIS_URL);
    const server = http.createServer(app);
    const io = createSocketServer(server, { redis: clients });
    await new Promise((resolve) => server.listen(0, resolve));
    await until(() => clients.pub.isReady && clients.sub.isReady);
    return { io, clients, url: `http://localhost:${server.address().port}` };
};

let one;
let two;
let sockets = [];

describeRedis('Два экземпляра с общим Redis', () => {
    beforeAll(async () => {
        const admin = createClient({ url: REDIS_URL });
        await admin.connect();
        await admin.flushDb();
        await admin.close();
        one = await startInstance();
        two = await startInstance();
        // подписки адаптеров успевают установиться
        await sleep(200);
    });

    afterEach(() => {
        sockets.forEach((s) => s.close());
        sockets = [];
    });

    afterAll(async () => {
        notify.setIO(null);
        for (const inst of [one, two]) {
            await new Promise((resolve) => { inst.io.close(() => resolve()); });
            await Promise.all([redis.closeClient(inst.clients.pub), redis.closeClient(inst.clients.sub)]);
        }
    });

    const connect = (inst, user) => new Promise((resolve, reject) => {
        const socket = Client(inst.url, {
            auth: { token: user.auth.slice('Bearer '.length) }, transports: ['websocket'], reconnection: false, forceNew: true
        });
        sockets.push(socket);
        socket.on('connect', () => resolve(socket));
        socket.on('connect_error', reject);
    });
    const waitFor = (socket, name, check = () => true) => new Promise((resolve) => {
        const handler = (payload) => {
            if (check(payload)) {
                socket.off(name, handler);
                resolve(payload);
            }
        };
        socket.on(name, handler);
    });

    it('сообщение чата видно между экземплярами, список участников комнаты общий', async () => {
        const event = await createEvent({ title: 'Общий чат' });
        const anna = await createUser({ name: 'Анна' });
        const ivan = await createUser({ name: 'Иван' });
        await registerUser(event, anna);
        await registerUser(event, ivan);
        const a = await connect(one, anna);
        const i = await connect(two, ivan);
        expect(await a.emitWithAck('event:join', { eventId: event.id })).toMatchObject({ ok: true });
        const joined = await i.emitWithAck('event:join', { eventId: event.id });
        expect(joined.members.map((m) => m.name).sort()).toEqual(['Анна', 'Иван']);

        const received = waitFor(i, 'chat:message');
        expect(await a.emitWithAck('chat:message', { eventId: event.id, text: 'Привет с первого экземпляра' })).toMatchObject({ ok: true });
        expect(await received).toMatchObject({ text: 'Привет с первого экземпляра', author: 'Анна' });
    });

    it('«онлайн» показывает пользователей с обоих экземпляров', async () => {
        const anna = await createUser({ name: 'Анна' });
        const ivan = await createUser({ name: 'Иван' });
        const a = await connect(one, anna);
        const both = waitFor(a, 'users:online', (list) => list.length === 2);
        const connected = waitFor(a, 'user:connected');
        const i = await connect(two, ivan);
        expect((await both).map((u) => u.name).sort()).toEqual(['Анна', 'Иван']);
        expect(await connected).toMatchObject({ name: 'Иван' });

        // вторая вкладка Ивана на другом экземпляре не объявляется заново, а закрытие одной вкладки – не уход
        const ivanTab2 = await connect(one, ivan);
        await sleep(200);
        const left = waitFor(a, 'user:disconnected');
        i.close();
        await sleep(300);
        let gone = false;
        left.then(() => { gone = true; });
        await sleep(200);
        expect(gone).toBe(false);
        ivanTab2.close();
        expect(await left).toMatchObject({ name: 'Иван' });
    });

    it('event:created доходит до клиентов всех экземпляров', async () => {
        notify.setIO(one.io);
        const admin = await createAdmin({ name: 'Организатор' });
        const onOne = await connect(one, await createUser());
        const onTwo = await connect(two, await createUser());
        const got = [waitFor(onOne, 'event:created'), waitFor(onTwo, 'event:created')];
        const res = await request(app).post('/api/v1/events').set('Authorization', admin.auth).send({
            title: 'Для всех экземпляров', type: 'meeting', timezone: 'Europe/Minsk', status: 'published',
            startsAt: new Date(Date.now() + 864e5).toISOString(), endsAt: new Date(Date.now() + 866e5).toISOString(),
            location: { city: 'Минск' }
        });
        expect(res.status).toBe(201);
        for (const payload of await Promise.all(got)) {
            expect(payload).toMatchObject({ event: { title: 'Для всех экземпляров' } });
        }
    });

    it('при недоступном Redis экземпляр работает локально: чат внутри экземпляра и fetchSockets без зависания', async () => {
        const event = await createEvent();
        const anna = await createUser({ name: 'Анна' });
        const ivan = await createUser({ name: 'Иван' });
        await registerUser(event, anna);
        await registerUser(event, ivan);
        const a = await connect(one, anna);
        const i = await connect(one, ivan);
        // имитация отказа: соединения экземпляра one считаются неготовыми
        const isReady = one.io.cluster.isReady;
        one.io.cluster.isReady = () => false;
        try {
            await a.emitWithAck('event:join', { eventId: event.id });
            const joined = await i.emitWithAck('event:join', { eventId: event.id });
            expect(joined.members).toHaveLength(2);
            const received = waitFor(i, 'chat:message');
            await a.emitWithAck('chat:message', { eventId: event.id, text: 'локально' });
            expect(await received).toMatchObject({ text: 'локально' });
        } finally {
            one.io.cluster.isReady = isReady;
        }
    });
});

describeRedis('Отказ и восстановление Redis', () => {
    it('после разрыва соединений клиент переподключается сам: состояние down → up', async () => {
        const clients = redis.createClients(REDIS_URL);
        await until(() => clients.pub.isReady && clients.sub.isReady);
        const ids = await Promise.all([clients.pub.sendCommand(['CLIENT', 'ID']), clients.sub.sendCommand(['CLIENT', 'ID'])]);
        const killer = createClient({ url: REDIS_URL });
        await killer.connect();
        for (const id of ids) await killer.sendCommand(['CLIENT', 'KILL', 'ID', String(id)]);
        await killer.close();
        await until(() => clients.pub.isReady && clients.sub.isReady, 8000);
        expect(await clients.pub.ping()).toBe('PONG');
        await Promise.all([redis.closeClient(clients.pub), redis.closeClient(clients.sub)]);
    });
});

describe('/ready при недоступном Redis', () => {
    const saved = process.env.REDIS_URL;
    afterAll(async () => {
        await redis.close();
        if (saved === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = saved;
    });

    it('redis: down и status degraded, код 200; экземпляр продолжает обслуживать запросы', async () => {
        // порт, на котором Redis нет: клиент пытается переподключаться в фоне
        process.env.REDIS_URL = 'redis://127.0.0.1:1';
        expect(redis.start()).toBe(true);
        const res = await request(app).get('/ready');
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: 'degraded', db: 'up', redis: 'down' });
        expect((await request(app).get('/api/v1/events')).status).toBe(200);
    });
});

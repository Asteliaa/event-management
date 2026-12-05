// Вход по QR-коду: одноразовая сессия в Redis, подтверждение с телефона, JWT компьютеру событием.
// Нужен TEST_REDIS_URL; без него проверяется только, что функция выключена
const REDIS_URL = process.env.TEST_REDIS_URL;
if (REDIS_URL) process.env.REDIS_URL = REDIS_URL;

const http = require('http');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const app = require('../src/app');
const createSocketServer = require('../src/socket');
const redis = require('../src/db/redis');
const notify = require('../src/socket/notify');
const { useTestDB, createUser } = require('./helpers');

useTestDB();

const api = '/api/v1/auth';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const describeRedis = REDIS_URL ? describe : describe.skip;

describeRedis('Вход по QR-коду', () => {
    let io;
    let url;
    const sockets = [];

    beforeAll(async () => {
        const server = http.createServer(app);
        io = createSocketServer(server);
        await new Promise((resolve) => server.listen(0, resolve));
        url = `http://localhost:${server.address().port}`;
        for (let i = 0; i < 100 && !redis.isReady(); i += 1) await sleep(50);
    });

    afterEach(() => {
        sockets.splice(0).forEach((s) => s.close());
        delete process.env.QR_LOGIN_TTL_SEC;
    });

    afterAll(async () => {
        await new Promise((resolve) => { io.close(() => resolve()); });
        notify.setIO(null);
        await redis.close();
        delete process.env.REDIS_URL;
    });

    // «Компьютер»: создает сессию и ждет в ее комнате
    const startOnComputer = async () => {
        const res = await request(app).post(`${api}/qr/start`).set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Firefox/133.0');
        expect(res.status).toBe(201);
        const socket = await new Promise((resolve, reject) => {
            const s = Client(url, { auth: { qrSession: res.body.id }, transports: ['websocket'], reconnection: false, forceNew: true });
            sockets.push(s);
            s.on('connect', () => resolve(s));
            s.on('connect_error', reject);
        });
        return { session: res.body, socket };
    };
    const approve = (user, id) => request(app).post(`${api}/qr/approve`).set('Authorization', user.auth).send({ id });

    it('функция включена: GET /auth/qr', async () => {
        expect((await request(app).get(`${api}/qr`)).body).toEqual({ enabled: true });
    });

    it('вход: телефон видит данные браузера, подтверждает, компьютер получает рабочий JWT', async () => {
        const user = await createUser({ name: 'Анна Петрова' });
        const { session, socket } = await startOnComputer();
        expect(session).toMatchObject({ expiresIn: 60 });
        expect(session.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(session.url).toMatch(new RegExp(`/qr-login/${session.id}$`));
        expect(session.qr).toMatch(/^<svg/);

        const info = await request(app).get(`${api}/qr/${session.id}`).set('Authorization', user.auth);
        expect(info.status).toBe(200);
        expect(info.body).toMatchObject({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/133.0' });
        expect(info.body.expiresIn).toBeGreaterThan(0);

        const approved = new Promise((resolve) => socket.once('qr:approved', resolve));
        expect((await approve(user, session.id)).status).toBe(200);
        const { token, user: who } = await approved;
        expect(who).toMatchObject({ name: 'Анна Петрова' });
        const me = await request(app).get(`${api}/me`).set('Authorization', `Bearer ${token}`);
        expect(me.status).toBe(200);
        expect(me.body.email).toBe(user.email);
    });

    it('повторное подтверждение – 410: сессия одноразовая (GETDEL)', async () => {
        const user = await createUser();
        const { session } = await startOnComputer();
        const [a, b] = await Promise.all([approve(user, session.id), approve(await createUser(), session.id)]);
        expect([a.status, b.status].sort()).toEqual([200, 410]);
        const again = await approve(user, session.id);
        expect(again.status).toBe(410);
        expect(again.body.error.code).toBe('QR_SESSION_GONE');
    });

    it('TTL: после истечения сессии подтверждение и просмотр – 410, гость не подключается', async () => {
        process.env.QR_LOGIN_TTL_SEC = '1';
        const user = await createUser();
        const { session } = await startOnComputer();
        expect(session.expiresIn).toBe(1);
        await sleep(1300);
        expect((await request(app).get(`${api}/qr/${session.id}`).set('Authorization', user.auth)).status).toBe(410);
        expect((await approve(user, session.id)).status).toBe(410);
        await expect(new Promise((resolve, reject) => {
            const s = Client(url, { auth: { qrSession: session.id }, transports: ['websocket'], reconnection: false, forceNew: true });
            sockets.push(s);
            s.on('connect', resolve);
            s.on('connect_error', reject);
        })).rejects.toThrow('Сессия входа истекла');
    });

    it('без авторизации – 401 на просмотр, подтверждение и отказ', async () => {
        const { session } = await startOnComputer();
        expect((await request(app).get(`${api}/qr/${session.id}`)).status).toBe(401);
        expect((await request(app).post(`${api}/qr/approve`).send({ id: session.id })).status).toBe(401);
        expect((await request(app).post(`${api}/qr/reject`).send({ id: session.id })).status).toBe(401);
    });

    it('отказ: компьютер получает qr:rejected, подтвердить после отказа нельзя', async () => {
        const user = await createUser();
        const { session, socket } = await startOnComputer();
        const rejected = new Promise((resolve) => socket.once('qr:rejected', resolve));
        let approvedEvent = false;
        socket.on('qr:approved', () => { approvedEvent = true; });
        expect((await request(app).post(`${api}/qr/reject`).set('Authorization', user.auth).send({ id: session.id })).status).toBe(200);
        expect(await rejected).toMatchObject({ reason: expect.any(String) });
        expect((await approve(user, session.id)).status).toBe(410);
        await sleep(100);
        expect(approvedEvent).toBe(false);
    });

    it('гость сессии не попадает в «онлайн» и не может войти в чат', async () => {
        const user = await createUser({ name: 'Иван' });
        const { socket: guest } = await startOnComputer();
        const member = await new Promise((resolve, reject) => {
            const s = Client(url, { auth: { token: user.auth.slice(7) }, transports: ['websocket'], reconnection: false, forceNew: true });
            sockets.push(s);
            s.once('users:online', (list) => resolve(list));
            s.on('connect_error', reject);
        });
        expect(member.map((u) => u.name)).toEqual(['Иван']);
        const ack = await Promise.race([guest.timeout(300).emitWithAck('event:join', { eventId: '1' }).catch(() => 'нет ответа'), sleep(500)]);
        expect(ack).toBe('нет ответа');
    });
});

describe('Вход по QR-коду без Redis', () => {
    it('функция выключена: GET /auth/qr – enabled: false, старт – 404 QR_LOGIN_DISABLED', async () => {
        // отдельная копия приложения без REDIS_URL
        const saved = process.env.REDIS_URL;
        delete process.env.REDIS_URL;
        let plain;
        let db;
        jest.isolateModules(() => {
            plain = require('../src/app');
            db = require('../src/db');
        });
        if (saved) process.env.REDIS_URL = saved;
        try {
            expect((await request(plain).get(`${api}/qr`)).body).toEqual({ enabled: false });
            const res = await request(plain).post(`${api}/qr/start`);
            expect(res.status).toBe(404);
            expect(res.body.error.code).toBe('QR_LOGIN_DISABLED');
        } finally {
            await db.sequelize.close();
        }
    });
});

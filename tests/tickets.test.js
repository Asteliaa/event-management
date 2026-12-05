// QR-билеты и чек-ин: GET /registrations/:id/ticket, POST /events/:id/check-in, событие checkin:new
const http = require('http');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const { createClient } = require('redis');
const app = require('../src/app');
const ticket = require('../src/utils/ticket');
const notify = require('../src/socket/notify');
const createSocketServer = require('../src/socket');
const redis = require('../src/db/redis');
const { Registration, Event } = require('../src/models');
const { useTestDB, createUser, createAdmin, createOrganizer, createEvent, registerUser } = require('./helpers');

useTestDB();

const api = '/api/v1';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Мероприятие идет сейчас (окно чек-ина открыто), участник зарегистрирован до начала
const setup = async ({ startsIn = -30 * 60e3, durationMs = 3 * 3600e3 } = {}) => {
    const organizer = await createOrganizer({ name: 'Мария Организатор' });
    const user = await createUser({ name: 'Анна Петрова' });
    // регистрация создается, пока мероприятие в будущем, затем время переносится напрямую в БД
    const event = await createEvent({ organizerId: organizer.id, title: 'Конференция', startsAt: new Date(Date.now() + 864e5) });
    const { registration } = await registerUser(event, user);
    const startsAt = new Date(Date.now() + startsIn);
    await Event.update({ startsAt, endsAt: new Date(startsAt.getTime() + durationMs) }, { where: { id: event.id } });
    return { organizer, user, event: await Event.findByPk(event.id), registration };
};

const getTicket = (user, registrationId) => request(app).get(`${api}/registrations/${registrationId}/ticket`).set('Authorization', user.auth);
const checkIn = (user, eventId, token) => request(app).post(`${api}/events/${eventId}/check-in`).set('Authorization', user.auth).send({ token });

afterEach(() => notify.setIO(null));

describe('Билет', () => {
    it('владелец активной регистрации получает токен и QR в SVG; в токене нет персональных данных', async () => {
        const { user, registration, event } = await setup({ startsIn: 864e5 });
        const res = await getTicket(user, registration.id);
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toMatch(/no-store/);
        expect(res.body.qr).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
        expect(res.body.event).toMatchObject({ id: String(event.id), title: 'Конференция' });
        const payload = JSON.parse(Buffer.from(res.body.token.split('.')[1], 'base64url').toString());
        expect(payload).toEqual({ r: String(registration.id), e: String(event.id), x: Math.floor(event.endsAt.getTime() / 1000) });
        expect(res.body.token).not.toMatch(new RegExp(user.email.split('@')[0]));
        expect(ticket.verify(res.body.token)).toMatchObject({ ok: true, registrationId: String(registration.id) });
    });

    it('чужая регистрация – 404, без входа – 401, отмененная – 409', async () => {
        const { user, registration } = await setup({ startsIn: 864e5 });
        expect((await getTicket(await createUser(), registration.id)).status).toBe(404);
        expect((await request(app).get(`${api}/registrations/${registration.id}/ticket`)).status).toBe(401);
        await Registration.update({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'user' }, { where: { id: registration.id } });
        const res = await getTicket(user, registration.id);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('REGISTRATION_CANCELLED');
    });
});

describe('Чек-ин', () => {
    it('успешный чек-ин: отметка в поле посещения, счетчики «пришло / зарегистрировано»', async () => {
        const { organizer, user, event, registration } = await setup();
        await registerUser(event, await createUser()).catch(() => {});
        const { token } = (await getTicket(user, registration.id)).body;
        const res = await checkIn(organizer, event.id, token);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            status: 'checkedIn', alreadyCheckedIn: false, registration: String(registration.id),
            participant: { name: 'Анна Петрова' }, arrived: 1
        });
        const saved = await Registration.findByPk(registration.id);
        expect(saved.attended).toBe(true);
        expect(String(saved.attendanceMarkedBy)).toBe(String(organizer.id));
        expect(new Date(res.body.checkedInAt).getTime()).toBe(saved.attendanceMarkedAt.getTime());
    });

    it('повтор: alreadyCheckedIn и время первой отметки, событие не рассылается повторно', async () => {
        const { organizer, user, event, registration } = await setup();
        const { token } = (await getTicket(user, registration.id)).body;
        const first = await checkIn(organizer, event.id, token);
        const emitted = [];
        notify.setIO({ to: () => ({ emit: (name, payload) => emitted.push({ name, payload }) }) });
        await sleep(20);
        const again = await checkIn(organizer, event.id, token);
        expect(again.status).toBe(200);
        expect(again.body).toMatchObject({ status: 'alreadyCheckedIn', alreadyCheckedIn: true, checkedInAt: first.body.checkedInAt, arrived: 1 });
        expect(emitted).toEqual([]);
    });

    it('два сканера одновременно: отметка одна', async () => {
        const { organizer, user, event, registration } = await setup();
        const admin = await createAdmin();
        const { token } = (await getTicket(user, registration.id)).body;
        const [a, b] = await Promise.all([checkIn(organizer, event.id, token), checkIn(admin, event.id, token)]);
        expect([a.body.status, b.body.status].sort()).toEqual(['alreadyCheckedIn', 'checkedIn']);
    });

    it('подделанная подпись и измененные данные – 422 TICKET_INVALID', async () => {
        const { organizer, user, event, registration } = await setup();
        const { token } = (await getTicket(user, registration.id)).body;
        const [prefix, data, sig] = token.split('.');
        const forgedSig = `${prefix}.${data}.${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`;
        const otherData = Buffer.from(JSON.stringify({ r: '1', e: String(event.id), x: 4102444800 })).toString('base64url');
        for (const bad of [forgedSig, `${prefix}.${otherData}.${sig}`, 'не билет', 'EH1..']) {
            const res = await checkIn(organizer, event.id, bad);
            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('TICKET_INVALID');
        }
        // подпись другим секретом
        const saved = process.env.TICKET_SECRET;
        process.env.TICKET_SECRET = 'другой-секрет';
        const foreign = ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: event.endsAt });
        process.env.TICKET_SECRET = saved;
        expect((await checkIn(organizer, event.id, foreign)).body.error.code).toBe('TICKET_INVALID');
        expect((await Registration.findByPk(registration.id)).attended).toBe(false);
    });

    it('истекший токен – 422 TICKET_EXPIRED', async () => {
        const { organizer, event, registration } = await setup();
        const expired = ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: new Date(Date.now() - 60e3) });
        const res = await checkIn(organizer, event.id, expired);
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('TICKET_EXPIRED');
    });

    it('чужой организатор – 403, участник – 403; администратор может отметить', async () => {
        const { user, event, registration } = await setup();
        const { token } = (await getTicket(user, registration.id)).body;
        expect((await checkIn(await createOrganizer(), event.id, token)).status).toBe(403);
        expect((await checkIn(user, event.id, token)).status).toBe(403);
        expect((await checkIn(await createAdmin(), event.id, token)).body.status).toBe('checkedIn');
    });

    it('билет другого мероприятия – 422 TICKET_WRONG_EVENT', async () => {
        const { organizer, user, registration } = await setup();
        const other = await createEvent({ organizerId: organizer.id, startsAt: new Date(Date.now() - 60e3) });
        const { token } = (await getTicket(user, registration.id)).body;
        const res = await checkIn(organizer, other.id, token);
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('TICKET_WRONG_EVENT');
    });

    it('отмененная регистрация – 409 REGISTRATION_CANCELLED', async () => {
        const { organizer, user, event, registration } = await setup();
        const { token } = (await getTicket(user, registration.id)).body;
        await Registration.update({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'user' }, { where: { id: registration.id } });
        const res = await checkIn(organizer, event.id, token);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('REGISTRATION_CANCELLED');
    });

    it('отмененное мероприятие – 409 EVENT_CANCELLED', async () => {
        const { organizer, user, event, registration } = await setup();
        const { token } = (await getTicket(user, registration.id)).body;
        await Event.update({ status: 'cancelled', cancelledAt: new Date() }, { where: { id: event.id } });
        const res = await checkIn(organizer, event.id, token);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('EVENT_CANCELLED');
    });

    it('вне окна: раньше чем за 2 часа до начала – CHECKIN_NOT_OPEN, за 2 часа – можно', async () => {
        const early = await setup({ startsIn: 3 * 3600e3 });
        const { token } = (await getTicket(early.user, early.registration.id)).body;
        const res = await checkIn(early.organizer, early.event.id, token);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('CHECKIN_NOT_OPEN');

        const soon = await setup({ startsIn: 110 * 60e3 });
        const t2 = (await getTicket(soon.user, soon.registration.id)).body.token;
        expect((await checkIn(soon.organizer, soon.event.id, t2)).body.status).toBe('checkedIn');
    });

    it('после окончания: токен действует до конца мероприятия – дальше TICKET_EXPIRED', async () => {
        const { organizer, event, registration } = await setup({ startsIn: -3 * 3600e3, durationMs: 3600e3 });
        const token = ticket.sign({ registrationId: registration.id, eventId: event.id, expiresAt: event.endsAt });
        expect((await checkIn(organizer, event.id, token)).body.error.code).toBe('TICKET_EXPIRED');
    });

    it('422 без токена; сводка для сканера: счетчики и список пришедших', async () => {
        const { organizer, user, event, registration } = await setup();
        expect((await request(app).post(`${api}/events/${event.id}/check-in`).set('Authorization', organizer.auth).send({})).status).toBe(422);
        const { token } = (await getTicket(user, registration.id)).body;
        await checkIn(organizer, event.id, token);
        const res = await request(app).get(`${api}/events/${event.id}/check-in`).set('Authorization', organizer.auth);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ arrived: 1, registered: 1, list: [{ participant: { name: 'Анна Петрова' } }] });
        expect((await request(app).get(`${api}/events/${event.id}/check-in`).set('Authorization', user.auth)).status).toBe(403);
    });
});

const describeRedis = process.env.TEST_REDIS_URL ? describe : describe.skip;

describeRedis('checkin:new между экземплярами через Redis', () => {
    const instances = [];
    afterAll(async () => {
        for (const inst of instances) {
            await new Promise((resolve) => { inst.io.close(() => resolve()); });
            await Promise.all([redis.closeClient(inst.clients.pub), redis.closeClient(inst.clients.sub)]);
        }
    });

    const startInstance = async () => {
        const clients = redis.createClients(process.env.TEST_REDIS_URL);
        const server = http.createServer(app);
        const io = createSocketServer(server, { redis: clients });
        await new Promise((resolve) => server.listen(0, resolve));
        for (let i = 0; i < 100 && !(clients.pub.isReady && clients.sub.isReady); i += 1) await sleep(50);
        const inst = { io, clients, url: `http://localhost:${server.address().port}` };
        instances.push(inst);
        return inst;
    };

    it('отметка на первом экземпляре – событие организатору, подключенному ко второму; участник события не получает', async () => {
        const admin = createClient({ url: process.env.TEST_REDIS_URL });
        await admin.connect();
        await admin.flushDb();
        await admin.close();
        const one = await startInstance();
        const two = await startInstance();
        await sleep(200);
        const { organizer, user, event, registration } = await setup();
        const connect = (inst, u) => new Promise((resolve, reject) => {
            const s = Client(inst.url, { auth: { token: u.auth.slice(7) }, transports: ['websocket'], reconnection: false, forceNew: true });
            s.on('connect', () => resolve(s));
            s.on('connect_error', reject);
        });
        const orgSocket = await connect(two, organizer);
        const userSocket = await connect(two, user);
        await sleep(200);
        let leaked = false;
        userSocket.on('checkin:new', () => { leaked = true; });
        const got = new Promise((resolve) => orgSocket.once('checkin:new', resolve));
        notify.setIO(one.io);
        const { token } = (await getTicket(user, registration.id)).body;
        expect((await checkIn(organizer, event.id, token)).body.status).toBe('checkedIn');
        expect(await got).toMatchObject({ eventId: String(event.id), participant: { name: 'Анна Петрова' }, arrived: 1, registered: 1 });
        await sleep(100);
        expect(leaked).toBe(false);
        orgSocket.close();
        userSocket.close();
    });
});

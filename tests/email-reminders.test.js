// Email-напоминания: outbox на notifications (docs/email-reminders.md)
const request = require('supertest');
const app = require('../src/app');
const config = require('../src/config');
const mail = require('../src/services/mail.service');
const emailReminders = require('../src/services/email-reminder.service');
const reminderScheduler = require('../src/jobs/reminderScheduler');
const { sequelize, Notification, Registration, User, Reminder } = require('../src/models');
const { useTestDB, createUser, createAdmin, createOrganizer, createEvent, registerUser, inDays } = require('./helpers');

useTestDB();

const api = '/api/v1';
// мероприятие в далеком будущем: 5 декабря 2030, 15:00 UTC = 18:00 в Минске
const STARTS = new Date('2030-12-05T15:00:00.000Z');
const ONLINE_URL = 'https://meet.example.com/secret-room-4711';
const RETRY_MS = config.emailReminders.retryMs;

let outbox;
let smtpDown;
beforeEach(() => {
    outbox = [];
    smtpDown = false;
    mail.setTestTransport({
        sendMail: async (message) => {
            if (smtpDown) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
            outbox.push(message);
        }
    });
});
afterAll(() => mail.setTestTransport(null));

// Уведомление-напоминание для зарегистрированного участника
const setup = async ({ eventData = {}, userData = {} } = {}) => {
    const organizer = await createOrganizer();
    const user = await createUser({ name: 'Анна Петрова', ...userData });
    const event = await createEvent({
        organizerId: organizer.id, title: 'Вебинар про Node.js', startsAt: STARTS, timezone: 'Europe/Minsk',
        location: { online: true, url: ONLINE_URL }, ...eventData
    });
    const { registration } = await registerUser(event, user);
    const notification = await Notification.create({
        userId: user.id, type: 'reminder', eventId: event.id, registrationId: registration.id,
        payload: { offsetMinutes: 1440 }, dedupKey: `reminder:${registration.id}:v1`
    });
    return { organizer, user, event, registration, notification };
};
const rows = (where = 'true', replacements = {}) => sequelize.query(`SELECT * FROM notifications WHERE ${where} ORDER BY id`, { replacements, type: 'SELECT' });
const row = async (id) => (await rows('id = :id', { id }))[0];

describe('Отправка писем', () => {
    it('письмо отправляется только после фиксации: незафиксированное уведомление проход не видит', async () => {
        const organizer = await createOrganizer();
        const user = await createUser({ name: 'Анна Петрова' });
        const event = await createEvent({ organizerId: organizer.id, startsAt: STARTS });
        const { registration } = await registerUser(event, user);

        const transaction = await sequelize.transaction();
        const created = await Notification.create({
            userId: user.id, type: 'reminder', eventId: event.id, registrationId: registration.id, payload: {}, dedupKey: 'x:1'
        }, { transaction });
        expect(await emailReminders.runOnce()).toMatchObject({ claimed: 0, sent: 0 });
        expect(outbox).toHaveLength(0);

        await transaction.commit();
        expect(await emailReminders.runOnce()).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
        expect(outbox).toHaveLength(1);
        expect((await row(created.id)).email_sent_at).toBeTruthy();
    });

    it('напоминание из планировщика уходит письмом: название, время в поясе мероприятия, ссылка на карточку', async () => {
        const organizer = await createOrganizer();
        const user = await createUser({ name: 'Анна Петрова' });
        const event = await createEvent({ organizerId: organizer.id, title: 'Вебинар про Node.js', startsAt: STARTS, timezone: 'Europe/Minsk' });
        const { registration } = await registerUser(event, user);
        // автоматическое напоминание создано при регистрации; приводим его к наступившему и запускаем планировщик
        await Reminder.update({ remindAt: new Date(Date.now() - 1000) }, { where: { registrationId: registration.id } });
        expect(await reminderScheduler.runOnce()).toBeGreaterThan(0);
        const [n] = await Notification.findAll({ where: { userId: user.id, type: 'reminder' } });
        expect(n).toBeTruthy();

        expect(await emailReminders.runOnce()).toMatchObject({ sent: 1 });
        const [mailMessage] = outbox;
        expect(mailMessage.to).toBe(user.email);
        expect(mailMessage.subject).toContain('Вебинар про Node.js');
        expect(mailMessage.subject).toContain('5 декабря 2030 г., 18:00 (Europe/Minsk, GMT+3)');
        expect(mailMessage.text).toContain('Анна Петрова');
        expect(mailMessage.text).toContain('5 декабря 2030 г., 18:00 (Europe/Minsk, GMT+3)');
        expect(mailMessage.text).toContain(`${config.appUrl}/events/${event.id}`);
    });

    it('время письма – в поясе мероприятия, а не сервера', async () => {
        const { event } = await setup({ eventData: { timezone: 'Asia/Tokyo' } });
        await emailReminders.runOnce();
        expect(outbox[0].text).toContain('6 декабря 2030 г., 00:00 (Asia/Tokyo, GMT+9)');
        expect(event.timezone).toBe('Asia/Tokyo');
    });

    it('в письме нет онлайн-ссылки подключения', async () => {
        await setup();
        await emailReminders.runOnce();
        expect(outbox).toHaveLength(1);
        const all = `${outbox[0].subject}\n${outbox[0].text}`;
        expect(all).not.toContain('meet.example.com');
        expect(all).not.toContain('secret-room');
        expect(all).not.toMatch(/https?:\/\/(?!.*\/events\/)/);
    });

    it('другие типы уведомлений письмом не дублируются', async () => {
        const { user, event, notification } = await setup();
        await notification.destroy();
        await Notification.create({ userId: user.id, type: 'event_cancelled', eventId: event.id, payload: {}, dedupKey: 'c:1' });
        expect(await emailReminders.runOnce()).toMatchObject({ claimed: 0 });
        expect(outbox).toHaveLength(0);
    });

    it('без настроенной почты проход ничего не делает и не тратит попытки', async () => {
        const { notification } = await setup();
        mail.setTestTransport(null);
        const saved = process.env.SMTP_HOST;
        process.env.SMTP_HOST = '';
        try {
            expect(mail.isConfigured()).toBe(false);
            expect(await emailReminders.runOnce()).toMatchObject({ skipped: true, claimed: 0, sent: 0 });
            expect((await row(notification.id)).email_attempts).toBe(0);
        } finally {
            if (saved === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = saved;
        }
    });
});

describe('Повторы и лимит попыток', () => {
    it('ошибка SMTP: попытка записана, повтор не раньше интервала, затем успех', async () => {
        const { notification } = await setup();
        smtpDown = true;
        const now = new Date();
        expect(await emailReminders.runOnce(now)).toMatchObject({ claimed: 1, sent: 0, failed: 1 });
        let r = await row(notification.id);
        expect(r).toMatchObject({ email_attempts: 1, email_last_error: 'ECONNREFUSED', email_sent_at: null });
        // адрес и текст письма в ошибку не попадают
        expect(r.email_last_error).not.toContain('@');

        // до истечения интервала письмо не берется повторно
        smtpDown = false;
        expect(await emailReminders.runOnce(new Date(now.getTime() + RETRY_MS - 1000))).toMatchObject({ claimed: 0 });
        expect(outbox).toHaveLength(0);

        // после интервала – успешная повторная отправка, ошибка очищается
        expect(await emailReminders.runOnce(new Date(now.getTime() + RETRY_MS + 1000))).toMatchObject({ claimed: 1, sent: 1 });
        r = await row(notification.id);
        expect(r).toMatchObject({ email_attempts: 2, email_last_error: null });
        expect(r.email_sent_at).toBeTruthy();
        expect(outbox).toHaveLength(1);
    });

    it('остановка на лимите попыток: больше письмо не берется, ошибка сохранена', async () => {
        const { notification } = await setup();
        smtpDown = true;
        const options = { ...config.emailReminders, retryMs: 0, maxAttempts: 3 };
        for (let i = 0; i < 3; i += 1) {
            expect(await emailReminders.runOnce(new Date(), options)).toMatchObject({ claimed: 1, failed: 1 });
        }
        expect(await emailReminders.runOnce(new Date(), options)).toMatchObject({ claimed: 0 });
        smtpDown = false;
        expect(await emailReminders.runOnce(new Date(), options)).toMatchObject({ claimed: 0 });
        expect(await row(notification.id)).toMatchObject({ email_attempts: 3, email_last_error: 'ECONNREFUSED', email_sent_at: null });
        expect(outbox).toHaveLength(0);
    });
});

describe('Нет дублей', () => {
    it('два прохода подряд – одно письмо', async () => {
        await setup();
        await emailReminders.runOnce();
        await emailReminders.runOnce();
        expect(outbox).toHaveLength(1);
    });

    it('два параллельных прохода: каждое уведомление уходит один раз', async () => {
        for (let i = 0; i < 4; i += 1) await setup();
        const options = { ...config.emailReminders, batch: 2 };
        const results = await Promise.all([
            emailReminders.runOnce(new Date(), options),
            emailReminders.runOnce(new Date(), options),
            emailReminders.runOnce(new Date(), options)
        ]);
        await emailReminders.runOnce(new Date(), options);
        await emailReminders.runOnce(new Date(), options);
        expect(results.reduce((s, r) => s + r.sent, 0)).toBeGreaterThan(0);
        const recipients = outbox.map((m) => m.to);
        expect(outbox).toHaveLength(4);
        expect(new Set(recipients).size).toBe(4);
        const all = await rows("type = 'reminder'");
        expect(all.every((r) => r.email_attempts === 1 && r.email_sent_at)).toBe(true);
    });

    it('параллельные проходы по одной пачке: SKIP LOCKED не отдает строку двум проходам', async () => {
        await setup();
        const claims = await Promise.all([
            emailReminders.claim(new Date(), config.emailReminders),
            emailReminders.claim(new Date(), config.emailReminders)
        ]);
        expect(claims.flat()).toHaveLength(1);
    });
});

describe('Когда письмо не отправляется', () => {
    const cases = {
        'мероприятие отменено': async ({ event }) => { await event.update({ status: 'cancelled', cancelledAt: new Date() }); },
        'регистрация отменена': async ({ registration }) => {
            await Registration.update({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'user' }, { where: { id: registration.id } });
        },
        'пользователь деактивирован': async ({ user }) => { await User.update({ status: 'deactivated', deactivatedAt: new Date(), deactivatedBy: 'user' }, { where: { id: user.id } }); },
        'пользователь удален': async ({ user }) => {
            await User.update({ status: 'deleted', deletedAt: new Date(), email: null, name: User.DELETED_NAME }, { where: { id: user.id } });
        },
        'пользователь заблокирован': async ({ user }) => { await User.update({ blocked: true, blockedAt: new Date() }, { where: { id: user.id } }); },
        'email_reminders = false': async ({ user }) => { await User.update({ emailReminders: false }, { where: { id: user.id } }); },
        'мероприятие уже началось': async ({ event }) => { await event.update({ startsAt: inDays(-1), endsAt: inDays(-1 + 0.1) }); },
        'уведомление устарело': async ({ notification }) => {
            await sequelize.query(`UPDATE notifications SET created_at = now() - interval '3 days' WHERE id = :id`, { replacements: { id: notification.id } });
        }
    };
    for (const [name, change] of Object.entries(cases)) {
        it(`${name}: письма нет`, async () => {
            const ctx = await setup();
            await change(ctx);
            expect(await emailReminders.runOnce()).toMatchObject({ claimed: 0, sent: 0 });
            expect(outbox).toHaveLength(0);
            expect((await row(ctx.notification.id)).email_attempts).toBe(0);
        });
    }

    it('после повторного включения настройки письмо уходит', async () => {
        const ctx = await setup({ userData: { emailReminders: false } });
        expect(await emailReminders.runOnce()).toMatchObject({ claimed: 0 });
        await User.update({ emailReminders: true }, { where: { id: ctx.user.id } });
        expect(await emailReminders.runOnce()).toMatchObject({ sent: 1 });
    });
});

describe('Настройка пользователя', () => {
    it('владелец меняет свою настройку, значение приходит в профиле', async () => {
        const user = await createUser();
        expect((await request(app).get(`${api}/auth/me`).set('Authorization', user.auth)).body.emailReminders).toBe(true);
        const res = await request(app).patch(`${api}/auth/me`).set('Authorization', user.auth).send({ emailReminders: false });
        expect(res.status).toBe(200);
        expect(res.body.emailReminders).toBe(false);
        expect((await User.findByPk(user.id)).emailReminders).toBe(false);
        expect((await request(app).get(`${api}/auth/me`).set('Authorization', user.auth)).body.emailReminders).toBe(false);
    });

    it('валидация: только boolean; без входа нельзя', async () => {
        const user = await createUser();
        for (const bad of ['false', 0, null, 'нет']) {
            const res = await request(app).patch(`${api}/auth/me`).set('Authorization', user.auth).send({ emailReminders: bad });
            expect(res.status).toBe(422);
        }
        expect((await request(app).patch(`${api}/auth/me`).send({ emailReminders: false })).status).toBe(401);
        expect((await User.findByPk(user.id)).emailReminders).toBe(true);
    });

    it('чужую настройку изменить нельзя: поля с чужим id отбрасываются, администратор через панель ее не меняет', async () => {
        const owner = await createUser();
        const stranger = await createUser();
        const admin = await createAdmin();
        // попытка указать чужой id: меняется только профиль вошедшего, чужой остается прежним
        for (const extra of [{ id: owner.id }, { userId: owner.id }, { user: owner.id }]) {
            const res = await request(app).patch(`${api}/auth/me`).set('Authorization', stranger.auth).send({ emailReminders: false, ...extra });
            expect(res.status).toBe(200);
            expect(res.body.id).toBe(String(stranger.id));
            expect((await User.findByPk(owner.id)).emailReminders).toBe(true);
        }
        expect((await User.findByPk(stranger.id)).emailReminders).toBe(false);
        // изменение чужого профиля через маршрут администратора не касается настройки
        await request(app).patch(`${api}/admin/users/${owner.id}`).set('Authorization', admin.auth).send({ emailReminders: false, blocked: false });
        expect((await User.findByPk(owner.id)).emailReminders).toBe(true);
        // маршрута для изменения настройки по id пользователя нет
        const noRoute = await request(app).patch(`${api}/auth/users/${owner.id}`).set('Authorization', stranger.auth).send({ emailReminders: false });
        expect(noRoute.status).toBe(404);
        expect((await User.findByPk(owner.id)).emailReminders).toBe(true);
    });
});

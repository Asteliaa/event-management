// Фоновые задачи под рекомендательной блокировкой PostgreSQL (pg_try_advisory_lock):
// при нескольких экземплярах backend проход каждой задачи выполняет только один из них
const { QueryTypes } = require('sequelize');
const { useTestDB, createUser, createOrganizer, createEvent, registerUser } = require('./helpers');
const { sequelize, Reminder, Notification } = require('../src/models');
const { LOCK_KEYS, withAdvisoryLock } = require('../src/jobs/lock');
const reminderScheduler = require('../src/jobs/reminderScheduler');
const emailJob = require('../src/jobs/emailReminders');
const chatJob = require('../src/jobs/chatReconcile');
const mail = require('../src/services/mail.service');
const notify = require('../src/socket/notify');
const ChatMessage = require('../src/models/ChatMessage');

useTestDB();

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Держит блокировку из отдельного соединения (как «другой экземпляр»), пока не вызвана release()
const holdLock = async (key) => {
    const t = await sequelize.transaction();
    await sequelize.query('SELECT pg_advisory_lock(:key)', { replacements: { key }, type: QueryTypes.SELECT, transaction: t });
    return async () => {
        await sequelize.query('SELECT pg_advisory_unlock(:key)', { replacements: { key }, type: QueryTypes.SELECT, transaction: t });
        await t.commit();
    };
};

afterAll(() => {
    notify.setIO(null);
    mail.setTestTransport(null);
});

describe('withAdvisoryLock', () => {
    it('у каждой задачи свой ключ', () => {
        expect(new Set(Object.values(LOCK_KEYS)).size).toBe(3);
    });

    it('два параллельных прохода: работа выполняется ровно один раз, второй пропущен', async () => {
        let runs = 0;
        const work = async () => {
            runs += 1;
            await sleep(200);
            return 'готово';
        };
        const results = await Promise.all([
            withAdvisoryLock(LOCK_KEYS.reminders, work),
            withAdvisoryLock(LOCK_KEYS.reminders, work)
        ]);
        expect(runs).toBe(1);
        expect(results.filter((r) => r.skipped)).toHaveLength(1);
        expect(results.find((r) => !r.skipped).result).toBe('готово');
    });

    it('после прохода блокировка снята, в том числе при ошибке', async () => {
        await expect(withAdvisoryLock(LOCK_KEYS.reminders, async () => { throw new Error('сбой'); })).rejects.toThrow('сбой');
        expect(await withAdvisoryLock(LOCK_KEYS.reminders, async () => 1)).toEqual({ skipped: false, result: 1 });
    });

    it('блокировки разных задач независимы', async () => {
        const release = await holdLock(LOCK_KEYS.reminders);
        try {
            expect((await withAdvisoryLock(LOCK_KEYS.emailOutbox, async () => 'ok')).skipped).toBe(false);
            expect((await withAdvisoryLock(LOCK_KEYS.reminders, async () => 'ok')).skipped).toBe(true);
        } finally {
            await release();
        }
    });
});

describe('Фоновые задачи', () => {
    // Наступившее напоминание зарегистрированного участника
    const dueReminder = async () => {
        const user = await createUser();
        const event = await createEvent({ organizerId: (await createOrganizer()).id, startsAt: new Date(Date.now() + 3 * 864e5) });
        const { registration } = await registerUser(event, user);
        await Reminder.update({ remindAt: new Date(Date.now() - 1000) }, { where: { registrationId: registration.id } });
        return { user, event, registration };
    };

    it('напоминания: два параллельных прохода создают уведомление один раз', async () => {
        notify.setIO({ to: () => ({ emit: () => {} }) });
        const { user } = await dueReminder();
        const results = await Promise.all([reminderScheduler.runLocked(), reminderScheduler.runLocked()]);
        const done = results.filter((r) => !r.skipped).reduce((sum, r) => sum + r.result, 0);
        expect(done).toBe(1);
        expect(await Notification.count({ where: { userId: user.id, type: 'reminder' } })).toBe(1);
    });

    it('напоминания: пока блокировку держит другой экземпляр, проход пропускается и ничего не делает', async () => {
        notify.setIO({ to: () => ({ emit: () => {} }) });
        const { user } = await dueReminder();
        const release = await holdLock(LOCK_KEYS.reminders);
        try {
            expect(await reminderScheduler.tick()).toMatchObject({ skipped: true });
            expect(await Notification.count({ where: { userId: user.id } })).toBe(0);
        } finally {
            await release();
        }
        expect(await reminderScheduler.tick()).toMatchObject({ skipped: false, result: 1 });
    });

    it('email-outbox: два параллельных прохода отправляют письмо один раз', async () => {
        const sent = [];
        mail.setTestTransport({ sendMail: async (m) => { await sleep(50); sent.push(m); } });
        notify.setIO({ to: () => ({ emit: () => {} }) });
        await dueReminder();
        await reminderScheduler.runLocked();
        const results = await Promise.all([emailJob.runLocked(), emailJob.runLocked()]);
        expect(sent).toHaveLength(1);
        expect(results.filter((r) => !r.skipped).reduce((s, r) => s + r.result.sent, 0)).toBe(1);
    });

    it('email-outbox: при занятой блокировке письмо не отправляется', async () => {
        const sent = [];
        mail.setTestTransport({ sendMail: async (m) => { sent.push(m); } });
        notify.setIO({ to: () => ({ emit: () => {} }) });
        await dueReminder();
        await reminderScheduler.runLocked();
        const release = await holdLock(LOCK_KEYS.emailOutbox);
        try {
            expect(await emailJob.tick()).toMatchObject({ skipped: true });
            expect(sent).toHaveLength(0);
        } finally {
            await release();
        }
        await emailJob.tick();
        expect(sent).toHaveLength(1);
    });

    it('сверка чата: параллельные проходы удаляют сообщения удаленного мероприятия один раз, при занятой блокировке – пропуск', async () => {
        await ChatMessage.create({
            eventId: '424242', eventCreatedAt: new Date(), userId: '1', author: 'Анна', text: 'привет'
        });
        const release = await holdLock(LOCK_KEYS.chatReconcile);
        try {
            expect(await chatJob.tick()).toMatchObject({ skipped: true });
            expect(await ChatMessage.countDocuments()).toBe(1);
        } finally {
            await release();
        }
        const results = await Promise.all([chatJob.runLocked(), chatJob.runLocked()]);
        const removed = results.filter((r) => !r.skipped).reduce((s, r) => s + r.result.removed, 0);
        expect(removed).toBe(1);
        expect(await ChatMessage.countDocuments()).toBe(0);
    });

    it('start() возвращает остановку, которая дожидается текущего прохода', async () => {
        const stop = reminderScheduler.start(60_000);
        await expect(stop()).resolves.toBeUndefined();
    });
});

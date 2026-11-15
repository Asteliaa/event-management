// К2. Лист ожидания: постановка и согласие, ответы формы (правила К1), порядок и продвижение при всех
// способах освобождения места, пропуск неактивных с сохранением очереди, пауза и сроки, закрытие очереди,
// отмена мероприятия, удаление и восстановление аккаунта, доступ до продвижения и гонки
const request = require('supertest');
const { QueryTypes } = require('sequelize');
const { useTestDB, createUser, createAdmin, createOrganizer, createEvent, inDays } = require('./helpers');
const app = require('../src/app');
const { sequelize, Event, Registration, Reminder, Notification, WaitlistEntry, WaitlistAnswer, User } = require('../src/models');
const scheduler = require('../src/jobs/reminderScheduler');

useTestDB();

const api = '/api/v1';
const auth = (req, user) => req.set('Authorization', user.auth);
const register = (event, user, body = {}) => auth(request(app).post(`${api}/events/${event.id}/registrations`), user).send(body);
const join = (event, user, body = { autoPromote: true }) => auth(request(app).post(`${api}/events/${event.id}/waitlist`), user).send(body);
const leave = (entryId, user) => auth(request(app).delete(`${api}/waitlist/${entryId}`), user);
const putAnswers = (entryId, user, body) => auth(request(app).put(`${api}/waitlist/${entryId}/answers`), user).send(body);
const cancelReg = (registrationId, user, body = {}) => auth(request(app).delete(`${api}/registrations/${registrationId}`), user).send(body);
const patchEvent = (event, user, body) => auth(request(app).patch(`${api}/events/${event.id}`), user).send(body);
const getEvent = (event, user) => auth(request(app).get(`${api}/events/${event.id}`), user);
const addQuestion = (event, user, body) => auth(request(app).post(`${api}/events/${event.id}/questions`), user).send(body);

const select = (sql, replacements = {}) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

// Инвариант: seats_taken = число активных регистраций и не больше вместимости
const assertSeats = async (event) => {
    const [row] = await select(
        `SELECT e.seats_taken, e.capacity, count(r.id) FILTER (WHERE r.status <> 'cancelled')::int AS active
         FROM events e LEFT JOIN registrations r ON r.event_id = e.id WHERE e.id = :id GROUP BY e.id`,
        { id: event.id }
    );
    expect(row.seats_taken).toBe(row.active);
    if (row.capacity !== null) expect(row.seats_taken).toBeLessThanOrEqual(row.capacity);
    return row;
};

const statuses = async (event) => (await WaitlistEntry.findAll({ where: { eventId: event.id }, order: [['id', 'ASC']] }))
    .map((e) => [String(e.userId), e.status]);

// Заполненное мероприятие: вместимость capacity, все места заняты участниками
const fullEvent = async (capacity = 1, data = {}) => {
    const organizer = await createOrganizer();
    const event = await createEvent({ organizerId: organizer.id, capacity, ...data });
    const participants = [];
    for (let i = 0; i < capacity; i += 1) {
        const user = await createUser();
        const res = await register(event, user);
        expect(res.status).toBe(201);
        participants.push({ user, registrationId: res.body.id });
    }
    return { organizer, event, participants };
};

const joinMany = async (event, count) => {
    const users = [];
    for (let i = 0; i < count; i += 1) {
        const user = await createUser();
        const res = await join(event, user);
        expect(res.status).toBe(201);
        users.push(Object.assign(user, { entryId: res.body.id }));
    }
    return users;
};

describe('постановка в лист ожидания', () => {
    it('на заполненное мероприятие: 201, место в очереди и согласие; повторно – ALREADY_WAITING', async () => {
        const { event } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        const b = await createUser();
        const res = await join(event, b);
        expect(res.body).toMatchObject({ status: 'waiting', ahead: 1, answers: [] });
        expect(res.body.consentAt).toBeTruthy();
        expect((await join(event, a)).body.error.code).toBe('ALREADY_WAITING');
    });

    it('без согласия на автоматическую запись – 422 CONSENT_REQUIRED', async () => {
        const { event } = await fullEvent(1);
        const user = await createUser();
        for (const body of [{}, { autoPromote: false }]) {
            const res = await join(event, user, body);
            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('CONSENT_REQUIRED');
        }
        expect((await join(event, user, { autoPromote: 'true' })).status).toBe(422);
        expect(await WaitlistEntry.count()).toBe(0);
    });

    it('есть свободные места или вместимость не ограничена – SEATS_AVAILABLE', async () => {
        const organizer = await createOrganizer();
        const user = await createUser();
        const limited = await createEvent({ organizerId: organizer.id, capacity: 5 });
        const unlimited = await createEvent({ organizerId: organizer.id, capacity: null });
        expect((await join(limited, user)).body.error.code).toBe('SEATS_AVAILABLE');
        expect((await join(unlimited, user)).body.error.code).toBe('SEATS_AVAILABLE');
    });

    it('пауза, истекший срок, начало, отмена и черновик не дают встать в очередь', async () => {
        const user = await createUser();
        const cases = [
            [{ registrationOpen: false }, 'REGISTRATION_CLOSED'],
            [{ registrationDeadline: inDays(-1) }, 'REGISTRATION_DEADLINE_PASSED']
        ];
        for (const [data, code] of cases) {
            const { event } = await fullEvent(1);
            await Event.update(data, { where: { id: event.id } });
            expect((await join(event, user)).body.error.code).toBe(code);
        }
        const { event } = await fullEvent(1);
        await Event.update({ startsAt: inDays(-1), endsAt: inDays(1) }, { where: { id: event.id } });
        expect((await join(event, user)).body.error.code).toBe('EVENT_PAST');
        const { event: cancelled } = await fullEvent(1);
        await Event.update({ status: 'cancelled', cancelledAt: new Date() }, { where: { id: cancelled.id } });
        expect((await join(cancelled, user)).body.error.code).toBe('EVENT_CANCELLED');
        const draft = await createEvent({ status: 'draft', capacity: 1 });
        expect((await join(draft, user)).status).toBe(404);
    });

    it('участник с активной регистрацией в очередь не встает; ожидающий не регистрируется напрямую', async () => {
        const { event, participants } = await fullEvent(1);
        expect((await join(event, participants[0].user)).body.error.code).toBe('ALREADY_REGISTERED');
        const [w] = await joinMany(event, 1);
        expect((await register(event, w)).body.error.code).toBe('ALREADY_WAITING');
        const other = await createUser();
        expect((await register(event, other)).body.error.code).toBe('NO_SEATS');
    });
});

describe('ответы на вопросы формы в очереди (общие правила К1)', () => {
    const textQ = { kind: 'text', label: 'Компания', required: true };

    it('обязательный вопрос, версия формы и строгие типы проверяются так же, как при записи', async () => {
        const organizer = await createOrganizer();
        const event = await createEvent({ organizerId: organizer.id, capacity: 1 });
        const q = (await addQuestion(event, organizer, textQ)).body;
        const flag = (await addQuestion(event, organizer, { kind: 'checkbox', label: 'Нужен пропуск' })).body;
        const first = await createUser();
        const { formVersion } = await Event.findByPk(event.id);
        expect((await register(event, first, { formVersion, answers: [{ question: q.id, value: 'ООО' }] })).status).toBe(201);

        const user = await createUser();
        expect((await join(event, user)).body.error.code).toBe('FORM_CHANGED');
        const missing = await join(event, user, { autoPromote: true, formVersion, answers: [] });
        expect(missing.status).toBe(422);
        expect(missing.body.error.details[0].field).toBe(`answers.${q.id}`);
        const wrongType = await join(event, user, {
            autoPromote: true, formVersion, answers: [{ question: q.id, value: 'ИП' }, { question: flag.id, value: 'false' }]
        });
        expect(wrongType.body.error.details).toEqual([{ field: `answers.${flag.id}`, message: 'Ответ на флажок – true или false' }]);
        const dup = await join(event, user, {
            autoPromote: true, formVersion, answers: [{ question: q.id, value: 'ИП' }, { question: q.id, value: 'ИП' }]
        });
        expect(dup.status).toBe(422);

        const ok = await join(event, user, { autoPromote: true, formVersion, answers: [{ question: q.id, value: 'ИП Петров' }] });
        expect(ok.status).toBe(201);
        expect(ok.body.answers.map((a) => a.display)).toEqual(['ИП Петров', 'нет']);
        expect(await WaitlistAnswer.count()).toBe(2);
    });

    it('ожидающий меняет ответы (версия формы сверяется); после продвижения – WAITLIST_PROMOTED', async () => {
        const organizer = await createOrganizer();
        const event = await createEvent({ organizerId: organizer.id, capacity: 1 });
        const q = (await addQuestion(event, organizer, { ...textQ, required: false })).body;
        const p = await createUser();
        const { formVersion } = await Event.findByPk(event.id);
        const reg = await register(event, p, { formVersion, answers: [] });
        const user = await createUser();
        const entry = (await join(event, user, { autoPromote: true, formVersion, answers: [{ question: q.id, value: 'А' }] })).body;

        expect((await putAnswers(entry.id, user, { formVersion: formVersion - 1, answers: [] })).body.error.code).toBe('FORM_CHANGED');
        const stranger = await createUser();
        expect((await putAnswers(entry.id, stranger, { formVersion, answers: [] })).status).toBe(403);
        const edited = await putAnswers(entry.id, user, { formVersion, answers: [{ question: q.id, value: 'Б' }] });
        expect(edited.status).toBe(200);
        expect(edited.body.map((a) => a.display)).toEqual(['Б']);

        await cancelReg(reg.body.id, p);
        expect((await putAnswers(entry.id, user, { formVersion, answers: [] })).body.error.code).toBe('WAITLIST_PROMOTED');
        // ответы перенесены в регистрацию
        const mine = await auth(request(app).get(`${api}/auth/me/registrations`), user);
        expect(mine.body[0].answers.map((a) => a.display)).toEqual(['Б']);
    });
});

describe('продвижение', () => {
    it('отмена участника: место получает первый в очереди – регистрация, ответы, напоминание, уведомление', async () => {
        const { event, participants } = await fullEvent(1);
        const [a, b] = await joinMany(event, 2);
        const res = await cancelReg(participants[0].registrationId, participants[0].user);
        expect(res.status).toBe(200);

        const entry = await WaitlistEntry.findByPk(a.entryId);
        expect(entry.status).toBe('promoted');
        const registration = await Registration.findByPk(entry.registrationId);
        expect(registration).toMatchObject({ status: 'registered' });
        expect(String(registration.userId)).toBe(String(a.id));
        expect(await Reminder.count({ where: { registrationId: registration.id, kind: 'auto', status: 'pending' } })).toBe(1);
        const notes = await Notification.findAll({ where: { userId: a.id } });
        expect(notes.map((n) => n.type)).toEqual(['waitlist_promoted']);
        expect(String(notes[0].registrationId)).toBe(String(registration.id));
        expect(await statuses(event)).toEqual([[String(a.id), 'promoted'], [String(b.id), 'waiting']]);
        await assertSeats(event);

        // карточка: у продвинутого – регистрация, у второго – место в очереди
        expect((await getEvent(event, a)).body).toMatchObject({ myRegistration: { status: 'registered' }, myWaitlist: null });
        expect((await getEvent(event, b)).body.myWaitlist).toMatchObject({ status: 'waiting', ahead: 0 });
    });

    it('отмена организатором с причиной тоже продвигает очередь', async () => {
        const { organizer, event, participants } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        expect((await cancelReg(participants[0].registrationId, organizer, { reason: 'Дубль' })).status).toBe(200);
        expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('promoted');
        await assertSeats(event);
    });

    it('до продвижения нет доступа участника: ссылки подключения, чата и своих напоминаний', async () => {
        const { event } = await fullEvent(1, { locationOnline: true, locationUrl: 'https://meet.example/secret', locationCity: null });
        const [w] = await joinMany(event, 1);
        const card = (await getEvent(event, w)).body;
        expect(card.location.url).toBeUndefined();
        expect(card.myRegistration).toBeNull();
        expect(card.myWaitlist.status).toBe('waiting');
        const reminder = await auth(request(app).post(`${api}/reminders`), w).send({ event: String(event.id), offsetMinutes: 60 });
        expect(reminder.status).toBeGreaterThanOrEqual(400);
        expect(await Reminder.count({ where: { userId: w.id } })).toBe(0);
        const { chatAccess } = require('../src/services/chat.service');
        expect((await chatAccess(await User.findByPk(w.id), event.id)).canWrite).toBeFalsy();
    });

    it('заблокированные и деактивированные пропускаются, но сохраняют место в очереди', async () => {
        const admin = await createAdmin();
        const { event, participants } = await fullEvent(2);
        const [a, b, c] = await joinMany(event, 3);
        await auth(request(app).patch(`${api}/admin/users/${a.id}`), admin).send({ blocked: true });
        await auth(request(app).post(`${api}/admin/users/${b.id}/deactivate`), admin);

        await cancelReg(participants[0].registrationId, participants[0].user);
        expect(await statuses(event)).toEqual([[String(a.id), 'waiting'], [String(b.id), 'waiting'], [String(c.id), 'promoted']]);

        // восстановление при занятых местах ничего не отзывает
        await auth(request(app).patch(`${api}/admin/users/${a.id}`), admin).send({ blocked: false });
        expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('waiting');
        await assertSeats(event);

        // следующее место – первому по очереди (A снова активен), B по-прежнему пропускается
        await cancelReg(participants[1].registrationId, participants[1].user);
        expect(await statuses(event)).toEqual([[String(a.id), 'promoted'], [String(b.id), 'waiting'], [String(c.id), 'promoted']]);

        // очередь у организатора: B помечен как неактивный
        const queue = await auth(request(app).get(`${api}/events/${event.id}/waitlist`), admin);
        expect(queue.body).toHaveLength(1);
        expect(queue.body[0]).toMatchObject({ status: 'waiting', inactive: true, ahead: 0 });
    });

    it('восстановление аккаунта при свободном месте: место достается восстановленному по очереди', async () => {
        const admin = await createAdmin();
        const { event, participants } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        await auth(request(app).post(`${api}/admin/users/${a.id}/deactivate`), admin);
        await cancelReg(participants[0].registrationId, participants[0].user);
        expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('waiting');
        expect((await Event.findByPk(event.id)).seatsTaken).toBe(0);

        await auth(request(app).post(`${api}/admin/users/${a.id}/reactivate`), admin);
        expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('promoted');
        await assertSeats(event);
    });

    it('самостоятельная деактивация и вход с паролем: продвижение при восстановлении', async () => {
        const { event, participants } = await fullEvent(1);
        const user = await createUser({ password: 'secret123' });
        const entry = (await join(event, user)).body;
        await auth(request(app).post(`${api}/auth/me/deactivate`), user).send({ password: 'secret123' });
        await cancelReg(participants[0].registrationId, participants[0].user);
        expect((await WaitlistEntry.findByPk(entry.id)).status).toBe('waiting');
        const login = await request(app).post(`${api}/auth/login`).send({ email: user.email, password: 'secret123' });
        expect(login.body.reactivated).toBe(true);
        expect((await WaitlistEntry.findByPk(entry.id)).status).toBe('promoted');
    });

    it('увеличение вместимости продвигает столько, сколько добавлено мест', async () => {
        const { organizer, event } = await fullEvent(1);
        const [a, b, c] = await joinMany(event, 3);
        expect((await patchEvent(event, organizer, { capacity: 3 })).status).toBe(200);
        expect(await statuses(event)).toEqual([[String(a.id), 'promoted'], [String(b.id), 'promoted'], [String(c.id), 'waiting']]);
        await assertSeats(event);
    });

    it('снятие вместимости продвигает всех подходящих', async () => {
        const { organizer, event } = await fullEvent(1);
        await joinMany(event, 3);
        expect((await patchEvent(event, organizer, { capacity: null })).status).toBe(200);
        expect((await statuses(event)).every(([, s]) => s === 'promoted')).toBe(true);
        const row = await assertSeats(event);
        expect(row.seats_taken).toBe(4);
    });

    it('пауза: снятие вместимости и освобождение мест не продвигают; открытие приема – продвигает', async () => {
        const { organizer, event, participants } = await fullEvent(1);
        const [a, b] = await joinMany(event, 2);
        await patchEvent(event, organizer, { registrationOpen: false });
        await cancelReg(participants[0].registrationId, participants[0].user);
        expect(await statuses(event)).toEqual([[String(a.id), 'waiting'], [String(b.id), 'waiting']]);
        await patchEvent(event, organizer, { capacity: null });
        expect(await statuses(event)).toEqual([[String(a.id), 'waiting'], [String(b.id), 'waiting']]);
        // напрямую на паузе записаться нельзя
        expect((await register(event, await createUser())).body.error.code).toBe('REGISTRATION_CLOSED');

        await patchEvent(event, organizer, { registrationOpen: true });
        expect(await statuses(event)).toEqual([[String(a.id), 'promoted'], [String(b.id), 'promoted']]);
        await assertSeats(event);
    });

    it('после срока записи снятие вместимости не продвигает', async () => {
        const { organizer, event } = await fullEvent(1, { registrationDeadline: inDays(1) });
        await joinMany(event, 1);
        await Event.update({ registrationDeadline: new Date(Date.now() - 1000) }, { where: { id: event.id } });
        await patchEvent(event, organizer, { capacity: null });
        expect((await statuses(event))[0][1]).toBe('waiting');
        await assertSeats(event);
    });

    it('прямая запись не перехватывает место у подходящего ожидающего (WAITLIST_PRIORITY)', async () => {
        const { event, participants } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        // искусственно: место свободно, ожидающий еще не продвинут (например, сбой между шагами)
        await sequelize.query(`UPDATE registrations SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'system' WHERE id = :id`,
            { replacements: { id: participants[0].registrationId } });
        await Event.update({ seatsTaken: 0 }, { where: { id: event.id } });
        const res = await register(event, await createUser());
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('WAITLIST_PRIORITY');
        expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('waiting');
    });
});

describe('выход и закрытие очереди', () => {
    it('выход: запись в истории, ответы удалены; повторная постановка – в конец очереди', async () => {
        const organizer = await createOrganizer();
        const event = await createEvent({ organizerId: organizer.id, capacity: 1 });
        const q = (await addQuestion(event, organizer, { kind: 'text', label: 'Компания' })).body;
        const { formVersion } = await Event.findByPk(event.id);
        await register(event, await createUser(), { formVersion, answers: [] });
        const a = await createUser();
        const b = await createUser();
        const entry = (await join(event, a, { autoPromote: true, formVersion, answers: [{ question: q.id, value: 'А' }] })).body;
        await join(event, b, { autoPromote: true, formVersion, answers: [] });

        const res = await leave(entry.id, a);
        expect(res.body).toMatchObject({ status: 'left', answers: [] });
        expect(await WaitlistAnswer.count({ where: { entryId: entry.id } })).toBe(0);
        expect((await leave(entry.id, a)).status).toBe(200);           // повторный выход ничего не меняет
        expect((await leave(entry.id, b)).status).toBe(403);

        const again = await join(event, a, { autoPromote: true, formVersion, answers: [] });
        expect(again.body.ahead).toBe(1);
    });

    it('удаленные при выходе ответы не подставляются при следующей записи', async () => {
        const organizer = await createOrganizer();
        const event = await createEvent({ organizerId: organizer.id, capacity: 1 });
        const q = (await addQuestion(event, organizer, { kind: 'text', label: 'Компания' })).body;
        const { formVersion } = await Event.findByPk(event.id);
        const user = await createUser();
        const first = await register(event, user, { formVersion, answers: [{ question: q.id, value: 'Старая' }] });
        await cancelReg(first.body.id, user);
        const form = async () => (await auth(request(app).get(`${api}/events/${event.id}/questions`), user)).body.prefill;
        expect(await form()).toEqual([{ question: q.id, value: 'Старая' }]);

        await register(event, await createUser(), { formVersion, answers: [] });
        const entry = (await join(event, user, { autoPromote: true, formVersion, answers: [{ question: q.id, value: 'Новая' }] })).body;
        await leave(entry.id, user);
        expect(await form()).toEqual([]);
    });

    it('выход после продвижения – WAITLIST_PROMOTED', async () => {
        const { event, participants } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        await cancelReg(participants[0].registrationId, participants[0].user);
        expect((await leave(a.entryId, a)).body.error.code).toBe('WAITLIST_PROMOTED');
    });

    it('планировщик закрывает очередь по сроку записи и по началу: уведомление, ответы удалены', async () => {
        const organizer = await createOrganizer();
        const byDeadline = await createEvent({ organizerId: organizer.id, capacity: 1, registrationDeadline: inDays(1) });
        const byStart = await createEvent({ organizerId: organizer.id, capacity: 1, startsAt: inDays(2) });
        const q = (await addQuestion(byDeadline, organizer, { kind: 'text', label: 'Компания' })).body;
        const v = (await Event.findByPk(byDeadline.id)).formVersion;
        await register(byDeadline, await createUser(), { formVersion: v, answers: [] });
        await register(byStart, await createUser());
        const a = await createUser();
        await join(byDeadline, a, { autoPromote: true, formVersion: v, answers: [{ question: q.id, value: 'А' }] });
        await join(byStart, a);

        await scheduler.runOnce(inDays(1.5));
        expect((await statuses(byDeadline))[0][1]).toBe('closed');
        expect((await statuses(byStart))[0][1]).toBe('waiting');
        await scheduler.runOnce(inDays(3));
        const entries = await WaitlistEntry.findAll({ order: [['id', 'ASC']] });
        expect(entries.map((e) => [e.status, e.closeReason])).toEqual([['closed', 'deadline'], ['closed', 'started']]);
        expect(await WaitlistAnswer.count()).toBe(0);
        const notes = await Notification.findAll({ where: { userId: a.id }, order: [['id', 'ASC']] });
        expect(notes.map((n) => [n.type, n.payload.reason])).toEqual([['waitlist_closed', 'deadline'], ['waitlist_closed', 'started']]);
        await scheduler.runOnce(inDays(3));
        expect(await Notification.count({ where: { userId: a.id } })).toBe(2);
    });

    it('отмена мероприятия: ожидающие получают event_cancelled, очередь закрывается', async () => {
        const { organizer, event } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        expect((await auth(request(app).post(`${api}/events/${event.id}/cancel`), organizer).send({})).status).toBe(200);
        const entry = await WaitlistEntry.findByPk(a.entryId);
        expect([entry.status, entry.closeReason]).toEqual(['closed', 'event_cancelled']);
        const notes = await Notification.findAll({ where: { userId: a.id } });
        expect(notes.map((n) => [n.type, n.registrationId])).toEqual([['event_cancelled', null]]);
    });

    it('перенос и смена места: уведомление получают и ожидающие', async () => {
        const { organizer, event } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        await patchEvent(event, organizer, { startsAt: inDays(8), endsAt: inDays(8.1) });
        await patchEvent(event, organizer, { location: { city: 'Гродно' } });
        const types = (await Notification.findAll({ where: { userId: a.id }, order: [['id', 'ASC']] })).map((n) => n.type);
        expect(types).toEqual(['event_rescheduled', 'event_location_changed']);
    });
});

describe('удаление аккаунта', () => {
    it('ожидающий удаляет аккаунт: запись закрыта (account_deleted), ответы удалены', async () => {
        const organizer = await createOrganizer();
        const event = await createEvent({ organizerId: organizer.id, capacity: 1 });
        const q = (await addQuestion(event, organizer, { kind: 'checkbox', label: 'Нужен пропуск' })).body;
        const v = (await Event.findByPk(event.id)).formVersion;
        await register(event, await createUser(), { formVersion: v, answers: [] });
        const user = await createUser({ password: 'secret123' });
        const entry = (await join(event, user, { autoPromote: true, formVersion: v, answers: [{ question: q.id, value: true }] })).body;
        expect((await auth(request(app).delete(`${api}/auth/me`), user).send({ password: 'secret123' })).status).toBe(204);
        const row = await WaitlistEntry.findByPk(entry.id);
        expect([row.status, row.closeReason]).toEqual(['closed', 'account_deleted']);
        expect(await WaitlistAnswer.count()).toBe(0);
    });

    it('удаление участника освобождает место – его получает очередь', async () => {
        const admin = await createAdmin();
        const { event, participants } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        expect((await auth(request(app).delete(`${api}/admin/users/${participants[0].user.id}`), admin)).status).toBe(204);
        expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('promoted');
        await assertSeats(event);
    });
});

describe('списки', () => {
    it('очередь мероприятия – владельцу и администратору, по порядку с ответами и email; остальным 403', async () => {
        const { organizer, event } = await fullEvent(1);
        const [a, b] = await joinMany(event, 2);
        const res = await auth(request(app).get(`${api}/events/${event.id}/waitlist`), organizer);
        expect(res.body.map((e) => [e.user.email, e.ahead, e.inactive])).toEqual([[a.email, 0, false], [b.email, 1, false]]);
        expect((await auth(request(app).get(`${api}/events/${event.id}/waitlist`), a)).status).toBe(403);
        expect((await getEvent(event, organizer)).body.waitlistCount).toBe(2);
        expect((await getEvent(event, a)).body.waitlistCount).toBeUndefined();
        expect((await getEvent(event, a)).body.waitlistOpen).toBe(true);
    });

    it('мои записи: ожидающие по умолчанию, история – status=all', async () => {
        const { event } = await fullEvent(1);
        const [a] = await joinMany(event, 1);
        const mine = await auth(request(app).get(`${api}/auth/me/waitlist`), a);
        expect(mine.body).toHaveLength(1);
        expect(mine.body[0]).toMatchObject({ status: 'waiting', ahead: 0, questionsCount: 0, event: { id: String(event.id) } });
        await leave(a.entryId, a);
        expect((await auth(request(app).get(`${api}/auth/me/waitlist`), a)).body).toHaveLength(0);
        expect((await auth(request(app).get(`${api}/auth/me/waitlist?status=all`), a)).body[0].status).toBe('left');
    });
});

describe('гонки', () => {
    it('две одновременные отмены при трех ожидающих: продвинуты первые двое по порядку', async () => {
        const { event, participants } = await fullEvent(2);
        const [a, b, c] = await joinMany(event, 3);
        const res = await Promise.all(participants.map((p) => cancelReg(p.registrationId, p.user)));
        expect(res.map((r) => r.status)).toEqual([200, 200]);
        expect(await statuses(event)).toEqual([[String(a.id), 'promoted'], [String(b.id), 'promoted'], [String(c.id), 'waiting']]);
        await assertSeats(event);
    });

    it('отмена и одновременная прямая запись постороннего: место получает очередь', async () => {
        for (let i = 0; i < 3; i += 1) {
            const { event, participants } = await fullEvent(1);
            const [a] = await joinMany(event, 1);
            const other = await createUser();
            const [cancelled, direct] = await Promise.all([
                cancelReg(participants[0].registrationId, participants[0].user),
                register(event, other)
            ]);
            expect(cancelled.status).toBe(200);
            expect(direct.status).toBe(409);
            expect((await WaitlistEntry.findByPk(a.entryId)).status).toBe('promoted');
            await assertSeats(event);
        }
    });

    it('выход и одновременное продвижение: либо вышел (место следующему), либо продвинут (выход отклонен)', async () => {
        for (let i = 0; i < 3; i += 1) {
            const { event, participants } = await fullEvent(1);
            const [a, b] = await joinMany(event, 2);
            const [left] = await Promise.all([leave(a.entryId, a), cancelReg(participants[0].registrationId, participants[0].user)]);
            const st = await statuses(event);
            if (left.status === 200) expect(st).toEqual([[String(a.id), 'left'], [String(b.id), 'promoted']]);
            else {
                expect(left.body.error.code).toBe('WAITLIST_PROMOTED');
                expect(st).toEqual([[String(a.id), 'promoted'], [String(b.id), 'waiting']]);
            }
            await assertSeats(event);
        }
    });

    it('постановка и одновременная отмена: либо в очереди и продвинут, либо SEATS_AVAILABLE', async () => {
        for (let i = 0; i < 3; i += 1) {
            const { event, participants } = await fullEvent(1);
            const user = await createUser();
            const [joined] = await Promise.all([join(event, user), cancelReg(participants[0].registrationId, participants[0].user)]);
            if (joined.status === 201) expect((await WaitlistEntry.findByPk(joined.body.id)).status).toBe('promoted');
            else expect(joined.body.error.code).toBe('SEATS_AVAILABLE');
            await assertSeats(event);
        }
    });

    it('увеличение вместимости и одновременные постановки: места не превышены, очередь согласована', async () => {
        const { organizer, event } = await fullEvent(1);
        await joinMany(event, 2);
        const users = await Promise.all([createUser(), createUser(), createUser()]);
        const res = await Promise.all([patchEvent(event, organizer, { capacity: 4 }), ...users.map((u) => join(event, u))]);
        expect(res[0].status).toBe(200);
        res.slice(1).forEach((r) => expect([201, 409]).toContain(r.status));
        // в зависимости от порядка: постановки раньше – продвинуты трое, позже – двое (остальным SEATS_AVAILABLE).
        // В любом случае: никто не ждет при свободном месте, а продвинутых столько, сколько добавлено занятых мест
        const row = await assertSeats(event);
        const waiting = await WaitlistEntry.count({ where: { eventId: event.id, status: 'waiting' } });
        if (waiting) expect(row.seats_taken).toBe(4);
        expect(await WaitlistEntry.count({ where: { eventId: event.id, status: 'promoted' } })).toBe(row.seats_taken - 1);
    });

    it('двойная постановка одного пользователя: одна запись, второй ответ – ALREADY_WAITING', async () => {
        const { event } = await fullEvent(1);
        const user = await createUser();
        const res = await Promise.all([join(event, user), join(event, user)]);
        expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(await WaitlistEntry.count({ where: { userId: user.id, status: 'waiting' } })).toBe(1);
    });

    it('удаление аккаунта и одновременная отмена на двух мероприятиях: без взаимной блокировки, места согласованы', async () => {
        const admin = await createAdmin();
        for (let i = 0; i < 3; i += 1) {
            const one = await fullEvent(1);
            const two = await fullEvent(1);
            const user = await createUser();
            // пользователь ждет на первом и зарегистрирован на втором
            await join(one.event, user);
            await sequelize.query('UPDATE events SET capacity = 2 WHERE id = :id', { replacements: { id: two.event.id } });
            expect((await register(two.event, user)).status).toBe(201);
            const [w2] = await joinMany(two.event, 1);
            const res = await Promise.all([
                auth(request(app).delete(`${api}/admin/users/${user.id}`), admin),
                cancelReg(one.participants[0].registrationId, one.participants[0].user),
                cancelReg(two.participants[0].registrationId, two.participants[0].user)
            ]);
            expect(res.map((r) => [r.status, r.body.error?.message])).toEqual([[204, undefined], [200, undefined], [200, undefined]]);
            await assertSeats(one.event);
            await assertSeats(two.event);
            // на втором мероприятии освободились два места (удаление и отмена) – ожидающий продвинут
            expect((await WaitlistEntry.findByPk(w2.entryId)).status).toBe('promoted');
            // у удаленного не осталось активного места на первом (мог быть продвинут до удаления – тогда регистрация отменена)
            expect(await Registration.count({ where: { eventId: one.event.id, userId: user.id, status: 'registered' } })).toBe(0);
            expect((await WaitlistEntry.findOne({ where: { eventId: one.event.id, userId: user.id } })).status).not.toBe('waiting');
        }
    });
});

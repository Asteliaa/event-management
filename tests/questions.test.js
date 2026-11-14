// К1. Вопросы регистрационной формы: правила фиксации, проверка ответов, права, правка ответов,
// CSV, удаление аккаунта и гонки между изменением формы, записью, правкой ответов и отменой
const request = require('supertest');
const { QueryTypes } = require('sequelize');
const { useTestDB, createUser, createAdmin, createOrganizer, createEvent, inDays } = require('./helpers');
const app = require('../src/app');
const { sequelize, Event, Registration, RegistrationAnswer, RegistrationQuestion } = require('../src/models');
const notify = require('../src/socket/notify');
const { cell } = require('../src/utils/csv');

useTestDB();

const api = '/api/v1';
const questionsUrl = (event) => `${api}/events/${event.id}/questions`;
const addQuestion = (event, user, body) => request(app).post(questionsUrl(event)).set('Authorization', user.auth).send(body);
const patchQuestion = (event, q, user, body) =>
    request(app).patch(`${questionsUrl(event)}/${q.id}`).set('Authorization', user.auth).send(body);
const deleteQuestion = (event, q, user) => request(app).delete(`${questionsUrl(event)}/${q.id}`).set('Authorization', user.auth);
const getForm = (event, user) => {
    const req = request(app).get(questionsUrl(event));
    return user ? req.set('Authorization', user.auth) : req;
};
const register = (event, user, body = {}) =>
    request(app).post(`${api}/events/${event.id}/registrations`).set('Authorization', user.auth).send(body);
const putAnswers = (registrationId, user, body) =>
    request(app).put(`${api}/registrations/${registrationId}/answers`).set('Authorization', user.auth).send(body);
const cancel = (registrationId, user, body = {}) =>
    request(app).delete(`${api}/registrations/${registrationId}`).set('Authorization', user.auth).send(body);

const formVersion = async (event) => (await Event.findByPk(event.id)).formVersion;
const seatsConsistent = async (event) => {
    const [row] = await sequelize.query(
        `SELECT e.seats_taken, count(r.id) FILTER (WHERE r.status <> 'cancelled')::int AS active
         FROM events e LEFT JOIN registrations r ON r.event_id = e.id WHERE e.id = :id GROUP BY e.id`,
        { replacements: { id: event.id }, type: QueryTypes.SELECT }
    );
    return row.seats_taken === row.active;
};

const setup = async (eventData = {}) => {
    const organizer = await createOrganizer();
    const event = await createEvent({ organizerId: organizer.id, ...eventData });
    return { organizer, event };
};

const textQ = { kind: 'text', label: 'Компания', required: true };
const choiceQ = { kind: 'choice', label: 'Уровень', options: [{ label: 'Начальный' }, { label: 'Средний' }, { label: 'Продвинутый' }] };
const checkQ = { kind: 'checkbox', label: 'Возьму документ для пропуска', required: true };

describe('вопросы формы: создание и проверка', () => {
    it('владелец создает вопросы трех видов, варианты получают стабильные уникальные id', async () => {
        const { organizer, event } = await setup();
        const t = await addQuestion(event, organizer, textQ);
        const c = await addQuestion(event, organizer, choiceQ);
        const f = await addQuestion(event, organizer, checkQ);
        expect([t.status, c.status, f.status]).toEqual([201, 201, 201]);
        const ids = c.body.options.map((o) => o.id);
        expect(new Set(ids).size).toBe(3);
        ids.forEach((id) => expect(id).toMatch(/^o[0-9a-f]{8}$/));
        expect(await formVersion(event)).toBe(4);

        // правка до первой регистрации: переданный id варианта сохраняется
        const edited = await patchQuestion(event, c.body, organizer, {
            label: 'Ваш уровень', options: [{ id: ids[0], label: 'Новичок' }, { label: 'Опытный' }]
        });
        expect(edited.status).toBe(200);
        expect(edited.body.options[0]).toEqual({ id: ids[0], label: 'Новичок' });
        expect(edited.body.options[1].id).not.toBe(ids[1]);
    });

    it('проверяет длины, варианты и тип', async () => {
        const { organizer, event } = await setup();
        expect((await addQuestion(event, organizer, { kind: 'text', label: 'ab' })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'text', label: 'x'.repeat(201) })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'text', label: 'Вопрос', help: 'x'.repeat(301) })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'choice', label: 'Выбор', options: [{ label: 'Один' }] })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'choice', label: 'Выбор' })).status).toBe(422);
        expect((await addQuestion(event, organizer, {
            kind: 'choice', label: 'Выбор', options: [{ label: 'Да' }, { label: 'да' }]
        })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'text', label: 'Текст', options: [{ label: 'a' }, { label: 'b' }] })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'date', label: 'Дата' })).status).toBe(422);
        expect((await addQuestion(event, organizer, { kind: 'text', label: 'Вопрос', required: 'true' })).status).toBe(422);
    });

    it('не больше 10 действующих вопросов', async () => {
        const { organizer, event } = await setup();
        for (let i = 0; i < 10; i += 1) {
            expect((await addQuestion(event, organizer, { kind: 'text', label: `Вопрос ${i}` })).status).toBe(201);
        }
        const res = await addQuestion(event, organizer, { kind: 'text', label: 'Лишний' });
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('QUESTIONS_LIMIT');
    });

    it('права: посторонний организатор и участник получают 403, гость – 401', async () => {
        const { event } = await setup();
        const other = await createOrganizer();
        const user = await createUser();
        expect((await addQuestion(event, other, textQ)).status).toBe(403);
        expect((await addQuestion(event, user, textQ)).status).toBe(403);
        expect((await request(app).post(questionsUrl(event)).send(textQ)).status).toBe(401);
        const admin = await createAdmin();
        expect((await addQuestion(event, admin, textQ)).status).toBe(201);
    });

    it('после начала и у отмененного мероприятия набор вопросов заморожен', async () => {
        const { organizer, event } = await setup({ startsAt: new Date(Date.now() - 3600e3), endsAt: inDays(1) });
        const res = await addQuestion(event, organizer, textQ);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('QUESTIONS_LOCKED');
        const { organizer: o2, event: cancelled } = await setup({ status: 'cancelled' });
        expect((await addQuestion(cancelled, o2, textQ)).body.error.code).toBe('QUESTIONS_LOCKED');
    });

    it('публичная выдача без служебных полей; черновик скрыт от посторонних', async () => {
        const { organizer, event } = await setup();
        await addQuestion(event, organizer, choiceQ);
        const pub = await getForm(event);
        expect(pub.status).toBe(200);
        expect(pub.body.formVersion).toBe(2);
        expect(Object.keys(pub.body.questions[0]).sort()).toEqual(['id', 'kind', 'label', 'options', 'required']);
        expect(pub.body.managed).toBeUndefined();
        const own = await getForm(event, organizer);
        expect(own.body.managed[0]).toMatchObject({ locked: false, hidden: false, answersCount: 0 });

        const { organizer: o2, event: draft } = await setup({ status: 'draft' });
        await addQuestion(draft, o2, textQ);
        expect((await getForm(draft)).status).toBe(404);
        expect((await getForm(draft, o2)).status).toBe(200);
    });
});

describe('фиксация структуры', () => {
    const prepared = async () => {
        const { organizer, event } = await setup();
        const t = (await addQuestion(event, organizer, { ...textQ, required: false })).body;
        const c = (await addQuestion(event, organizer, { ...choiceQ, required: true })).body;
        const user = await createUser();
        const reg = await register(event, user, {
            formVersion: await formVersion(event),
            answers: [{ question: c.id, value: c.options[0].id }]
        });
        expect(reg.status).toBe(201);
        return { organizer, event, t, c, user, reg: reg.body };
    };

    it('после первой регистрации нельзя менять тип, формулировку, варианты, делать обязательным и удалять', async () => {
        const { organizer, event, t, c } = await prepared();
        for (const body of [{ kind: 'checkbox' }, { label: 'Другая формулировка' }, { options: [{ label: 'А' }, { label: 'Б' }] }, { required: true }]) {
            const res = await patchQuestion(event, body.options ? c : t, organizer, body);
            expect(res.status).toBe(409);
            expect(res.body.error.code).toBe('QUESTION_LOCKED');
        }
        const del = await deleteQuestion(event, t, organizer);
        expect(del.status).toBe(409);
        expect(del.body.error.code).toBe('QUESTION_HAS_ANSWERS');
    });

    it('можно менять подсказку и порядок, снимать обязательность и скрывать', async () => {
        const { organizer, event, t, c } = await prepared();
        expect((await patchQuestion(event, t, organizer, { help: 'Где вы работаете' })).status).toBe(200);
        expect((await patchQuestion(event, c, organizer, { required: false })).body.required).toBe(false);
        const order = await request(app).put(`${questionsUrl(event)}/order`).set('Authorization', organizer.auth).send({ ids: [c.id, t.id] });
        expect(order.status).toBe(200);
        expect(order.body.map((q) => q.id)).toEqual([c.id, t.id]);
        const hidden = await patchQuestion(event, t, organizer, { hidden: true });
        expect(hidden.body.hidden).toBe(true);
        // скрытие окончательное: ни вернуть, ни изменить
        expect((await patchQuestion(event, t, organizer, { hidden: false })).status).toBe(422);
        expect((await patchQuestion(event, t, organizer, { help: 'Еще' })).status).toBe(409);
        expect((await getForm(event)).body.questions.map((q) => q.id)).toEqual([c.id]);
    });

    it('новые вопросы после первой регистрации – только необязательные', async () => {
        const { organizer, event } = await prepared();
        const req = await addQuestion(event, organizer, { kind: 'text', label: 'Новый обязательный', required: true });
        expect(req.status).toBe(409);
        const opt = await addQuestion(event, organizer, { kind: 'text', label: 'Новый необязательный' });
        expect(opt.status).toBe(201);
        expect(opt.body.locked).toBe(true);
        expect((await patchQuestion(event, opt.body, organizer, { required: true })).status).toBe(409);
    });

    it('вопрос, добавленный после первой регистрации, зафиксирован сразу – без новой регистрации', async () => {
        const { organizer, event, user, reg } = await prepared();
        const choice = (await addQuestion(event, organizer, {
            kind: 'choice', label: 'Формат участия', help: 'Можно уточнить позже', options: [{ label: 'Очно' }, { label: 'Онлайн' }]
        })).body;
        const text = (await addQuestion(event, organizer, { kind: 'text', label: 'Вопрос спикеру' })).body;
        expect([choice.locked, text.locked]).toEqual([true, true]);
        const before = await Registration.count({ where: { eventId: event.id } });

        // структура: тип, формулировка, варианты, обязательность, удаление – отклоняются
        for (const body of [{ label: 'Другая формулировка' }, { kind: 'text' }, { options: [{ label: 'А' }, { label: 'Б' }] }, { required: true }]) {
            const res = await patchQuestion(event, choice, organizer, body);
            expect(res.status).toBe(409);
            expect(res.body.error.code).toBe('QUESTION_LOCKED');
        }
        expect((await deleteQuestion(event, text, organizer)).body.error.code).toBe('QUESTION_HAS_ANSWERS');

        // существующий участник отвечает через правку – фиксация остается прежней
        const version = await formVersion(event);
        const answered = await putAnswers(reg.id, user, {
            formVersion: version,
            answers: [...reg.answers.map((a) => ({ question: a.question.id, value: a.value })), { question: choice.id, value: choice.options[1].id }]
        });
        expect(answered.status).toBe(200);
        expect((await patchQuestion(event, choice, organizer, { label: 'После ответа' })).status).toBe(409);

        // разрешенное: подсказка, порядок, снятие обязательности (уже необязателен), скрытие
        expect((await patchQuestion(event, choice, organizer, { help: 'Уточнение без изменения смысла' })).body.help).toBe('Уточнение без изменения смысла');
        expect((await patchQuestion(event, choice, organizer, { required: false })).status).toBe(200);
        const ids = (await getForm(event, organizer)).body.managed.filter((q) => !q.hidden).map((q) => q.id).reverse();
        expect((await request(app).put(`${questionsUrl(event)}/order`).set('Authorization', organizer.auth).send({ ids })).status).toBe(200);
        expect((await patchQuestion(event, text, organizer, { hidden: true })).body.hidden).toBe(true);
        // ни одной новой регистрации не было
        expect(await Registration.count({ where: { eventId: event.id } })).toBe(before);
    });

    it('фиксация сохраняется после отмены регистрации и удаления аккаунта (не зависит от числа ответов)', async () => {
        const { organizer, event, t, user, reg } = await prepared();
        expect((await cancel(reg.id, user)).status).toBe(200);
        await request(app).delete(`${api}/auth/me`).set('Authorization', user.auth).send({ password: 'secret123' });
        expect(await RegistrationAnswer.count({ where: { eventId: event.id } })).toBe(0);
        expect((await patchQuestion(event, t, organizer, { label: 'Совсем другое' })).status).toBe(409);
        expect((await addQuestion(event, organizer, { kind: 'text', label: 'Обязательный', required: true })).status).toBe(409);
        expect((await deleteQuestion(event, t, organizer)).status).toBe(409);
    });

    it('незафиксированный вопрос удаляется, версия формы растет', async () => {
        const { organizer, event } = await setup();
        const q = (await addQuestion(event, organizer, textQ)).body;
        const before = await formVersion(event);
        expect((await deleteQuestion(event, q, organizer)).status).toBe(204);
        expect(await formVersion(event)).toBe(before + 1);
    });
});

describe('ответы при записи', () => {
    const form = async () => {
        const { organizer, event } = await setup();
        const t = (await addQuestion(event, organizer, textQ)).body;
        const c = (await addQuestion(event, organizer, { ...choiceQ, required: true })).body;
        const f = (await addQuestion(event, organizer, checkQ)).body;
        const o = (await addQuestion(event, organizer, { kind: 'checkbox', label: 'Хочу получить слайды' })).body;
        return { organizer, event, t, c, f, o, version: await formVersion(event) };
    };

    it('сохраняет ответы, false необязательного флажка – полноценное значение', async () => {
        const { event, t, c, f, o, version } = await form();
        const user = await createUser();
        const res = await register(event, user, {
            formVersion: version,
            answers: [{ question: t.id, value: '  ООО Ромашка ' }, { question: c.id, value: c.options[1].id }, { question: f.id, value: true }]
        });
        expect(res.status).toBe(201);
        const byQ = Object.fromEntries(res.body.answers.map((a) => [a.question.id, a]));
        expect(byQ[t.id].value).toBe('ООО Ромашка');
        expect(byQ[c.id].display).toBe('Средний');
        expect(byQ[o.id]).toMatchObject({ value: false, display: 'нет' });
    });

    it('проверка на сервере: обязательность, варианты, типы без преобразования, чужие и повторные вопросы', async () => {
        const { organizer, event, t, c, f, version } = await form();
        const other = await createEvent({ organizerId: organizer.id });
        const foreign = (await addQuestion(other, organizer, { kind: 'text', label: 'Чужой' })).body;
        const user = await createUser();
        const ok = [{ question: t.id, value: 'Ромашка' }, { question: c.id, value: c.options[0].id }, { question: f.id, value: true }];
        const cases = [
            [ok.slice(1), `answers.${t.id}`],
            [[{ question: t.id, value: '   ' }, ...ok.slice(1)], `answers.${t.id}`],
            [[ok[0], { question: c.id, value: 'o00000000' }, ok[2]], `answers.${c.id}`],
            [[ok[0], ok[1], { question: f.id, value: 'false' }], `answers.${f.id}`],
            [[ok[0], ok[1], { question: f.id, value: false }], `answers.${f.id}`],
            [[{ question: t.id, value: 'x'.repeat(501) }, ok[1], ok[2]], `answers.${t.id}`],
            [[...ok, { question: foreign.id, value: 'ответ' }], `answers.${foreign.id}`]
        ];
        for (const [answers, field] of cases) {
            const res = await register(event, user, { formVersion: version, answers });
            expect(res.status).toBe(422);
            expect(res.body.error.details.map((d) => d.field)).toContain(field);
        }
        const dup = await register(event, user, { formVersion: version, answers: [...ok, ok[0]] });
        expect(dup.status).toBe(422);
        const num = await register(event, user, { formVersion: version, answers: [{ question: t.id, value: 5 }, ...ok.slice(1)] });
        expect(num.status).toBe(422);
        // ни одна неудачная попытка не заняла место
        expect((await Event.findByPk(event.id)).seatsTaken).toBe(0);
        expect((await register(event, user, { formVersion: version, answers: ok })).status).toBe(201);
    });

    it('FORM_CHANGED: устаревшая версия или запись без версии при наличии вопросов, место не занимается', async () => {
        const { organizer, event } = await setup();
        const user = await createUser();
        // без вопросов – запись в один клик
        const plain = await createEvent({ organizerId: organizer.id });
        expect((await register(plain, user)).status).toBe(201);

        await addQuestion(event, organizer, { kind: 'text', label: 'Необязательный' });
        const noVersion = await register(event, user, {});
        expect(noVersion.status).toBe(409);
        expect(noVersion.body.error.code).toBe('FORM_CHANGED');
        expect(noVersion.body.error.form.questions).toHaveLength(1);
        expect(noVersion.body.error.form.formVersion).toBe(2);
        const stale = await register(event, user, { formVersion: 1 });
        expect(stale.body.error.code).toBe('FORM_CHANGED');
        expect((await Event.findByPk(event.id)).seatsTaken).toBe(0);
        expect(await Registration.count({ where: { eventId: event.id } })).toBe(0);
        expect((await register(event, user, { formVersion: 2 })).status).toBe(201);
    });

    it('ответы не попадают в публичную карточку и в событие Socket.IO', async () => {
        const { event, t, c, f, version } = await form();
        const user = await createUser();
        const spy = jest.spyOn(notify, 'toRooms');
        await register(event, user, {
            formVersion: version,
            answers: [{ question: t.id, value: 'Секретная компания' }, { question: c.id, value: c.options[0].id }, { question: f.id, value: true }]
        });
        const payloads = JSON.stringify(spy.mock.calls);
        spy.mockRestore();
        expect(payloads).not.toContain('Секретная компания');
        const card = await request(app).get(`${api}/events/${event.id}`).set('Authorization', user.auth);
        expect(JSON.stringify(card.body)).not.toContain('Секретная компания');
        const pub = await getForm(event, user);
        expect(JSON.stringify(pub.body)).not.toContain('Секретная компания');
    });
});

describe('правка своих ответов', () => {
    const registered = async (eventData) => {
        const { organizer, event } = await setup(eventData);
        const t = (await addQuestion(event, organizer, textQ)).body;
        const user = await createUser();
        const version = await formVersion(event);
        const reg = (await register(event, user, { formVersion: version, answers: [{ question: t.id, value: 'Первая' }] })).body;
        return { organizer, event, t, user, reg, version };
    };

    it('участник меняет ответы до начала: место, регистрация и напоминания не меняются; закрытая запись не мешает', async () => {
        const { event, t, user, reg, version } = await registered();
        const reminders = await sequelize.query('SELECT id, remind_at FROM reminders WHERE registration_id = :id ORDER BY id',
            { replacements: { id: reg.id }, type: QueryTypes.SELECT });
        await Event.update({ registrationOpen: false }, { where: { id: event.id } });
        const res = await putAnswers(reg.id, user, { formVersion: version, answers: [{ question: t.id, value: 'Вторая' }] });
        expect(res.status).toBe(200);
        expect(res.body[0].value).toBe('Вторая');
        expect((await Event.findByPk(event.id)).seatsTaken).toBe(1);
        expect(await Registration.count({ where: { eventId: event.id } })).toBe(1);
        const after = await sequelize.query('SELECT id, remind_at FROM reminders WHERE registration_id = :id ORDER BY id',
            { replacements: { id: reg.id }, type: QueryTypes.SELECT });
        expect(after).toEqual(reminders);
    });

    it('только владелец; не после отмены, не после начала; версия формы обязательна', async () => {
        const { organizer, event, t, user, reg, version } = await registered();
        const body = { formVersion: version, answers: [{ question: t.id, value: 'Чужая правка' }] };
        expect((await putAnswers(reg.id, organizer, body)).status).toBe(403);
        expect((await putAnswers(reg.id, await createAdmin(), body)).status).toBe(403);
        expect((await putAnswers(reg.id, user, { answers: body.answers })).status).toBe(422);
        expect((await putAnswers(reg.id, user, { ...body, formVersion: version - 1 })).body.error.code).toBe('FORM_CHANGED');
        await Event.update({ startsAt: new Date(Date.now() - 60e3), endsAt: inDays(1) }, { where: { id: event.id } });
        expect((await putAnswers(reg.id, user, body)).body.error.code).toBe('EVENT_STARTED');
        await Event.update({ startsAt: inDays(3), endsAt: inDays(4) }, { where: { id: event.id } });
        await cancel(reg.id, user);
        expect((await putAnswers(reg.id, user, body)).body.error.code).toBe('REGISTRATION_CANCELLED');
    });

    it('ответы на скрытые вопросы остаются и не редактируются', async () => {
        const { organizer, event, t, user, reg } = await registered();
        await patchQuestion(event, t, organizer, { hidden: true });
        const n = (await addQuestion(event, organizer, { kind: 'text', label: 'Новый вопрос' })).body;
        const version = await formVersion(event);
        const hidden = await putAnswers(reg.id, user, { formVersion: version, answers: [{ question: t.id, value: 'Правка' }] });
        expect(hidden.status).toBe(422);
        const ok = await putAnswers(reg.id, user, { formVersion: version, answers: [{ question: n.id, value: 'Ответ на новый' }] });
        expect(ok.status).toBe(200);
        const old = ok.body.find((a) => a.question.id === t.id);
        expect(old).toMatchObject({ value: 'Первая', question: { hidden: true } });
        // в «Моих записях» участник видит и ответ на скрытый вопрос
        const mine = await request(app).get(`${api}/auth/me/registrations`).set('Authorization', user.auth);
        expect(mine.body[0].answers.map((a) => a.question.label)).toEqual(expect.arrayContaining(['Компания', 'Новый вопрос']));
    });
});

describe('повторная запись', () => {
    it('подставляет прежние ответы только на нескрытые зафиксированные вопросы; старые ответы остаются', async () => {
        const { organizer, event } = await setup();
        const a = (await addQuestion(event, organizer, { kind: 'text', label: 'Остается' })).body;
        const b = (await addQuestion(event, organizer, { kind: 'text', label: 'Будет скрыт' })).body;
        const user = await createUser();
        let version = await formVersion(event);
        const first = (await register(event, user, { formVersion: version, answers: [{ question: a.id, value: 'A1' }, { question: b.id, value: 'B1' }] })).body;
        await cancel(first.id, user);
        await patchQuestion(event, b, organizer, { hidden: true });
        await addQuestion(event, organizer, { kind: 'text', label: 'Новый' });

        const formRes = await getForm(event, user);
        expect(formRes.body.prefill).toEqual([{ question: a.id, value: 'A1' }]);
        version = formRes.body.formVersion;
        const second = await register(event, user, { formVersion: version, answers: [{ question: a.id, value: 'A2' }] });
        expect(second.status).toBe(201);
        expect(await RegistrationAnswer.count({ where: { registrationId: first.id } })).toBe(2);
        expect((await getForm(event, user)).body.prefill).toEqual([]);
    });
});

describe('выдача организатору, CSV и удаление аккаунта', () => {
    it('организатор видит ответы в списке и CSV (включая скрытые вопросы), CSV защищен от формул', async () => {
        const { organizer, event } = await setup();
        const t = (await addQuestion(event, organizer, { kind: 'text', label: '=Опасная формулировка' })).body;
        const c = (await addQuestion(event, organizer, {
            kind: 'choice', label: 'Выбор', options: [{ label: '@вариант' }, { label: 'Обычный; с разделителем' }]
        })).body;
        const user = await createUser({ name: '+Иван "Ваня"' });
        const version = await formVersion(event);
        await register(event, user, {
            formVersion: version,
            answers: [{ question: t.id, value: '=HYPERLINK("http://evil")\nвторая строка' }, { question: c.id, value: c.options[0].id }]
        });
        await patchQuestion(event, c, organizer, { hidden: true });

        const list = await request(app).get(`${api}/events/${event.id}/registrations`).set('Authorization', organizer.auth);
        expect(list.body[0].answers).toHaveLength(2);
        const csv = await request(app).get(`${api}/events/${event.id}/registrations?format=csv`).set('Authorization', organizer.auth);
        const text = csv.text;
        expect(text).toContain(`'=Опасная формулировка`);
        expect(text).toContain('Выбор (скрыт)');
        expect(text).toContain(`"'=HYPERLINK(""http://evil"")\nвторая строка"`);
        expect(text).toContain(`'@вариант`);
        expect(text).toContain(`"'+Иван ""Ваня"""`);
        expect(text).not.toMatch(/(^|;)[=+@]/m);

        // участник и посторонний организатор списка не видят
        expect((await request(app).get(`${api}/events/${event.id}/registrations`).set('Authorization', user.auth)).status).toBe(403);
    });

    it('ячейки CSV: кавычки, разделители, переносы и формулы', () => {
        expect(cell('a;b')).toBe('"a;b"');
        expect(cell('a"b')).toBe('"a""b"');
        expect(cell('a\r\nb')).toBe('"a\r\nb"');
        expect(cell('-1+2')).toBe(`'-1+2`);
        expect(cell('\tx')).toBe(`'\tx`);
        expect(cell('обычный')).toBe('обычный');
        expect(cell(null)).toBe('');
    });

    it('удаление аккаунта удаляет все ответы участника: текст, варианты и флажки', async () => {
        const { organizer, event } = await setup();
        const t = (await addQuestion(event, organizer, { kind: 'text', label: 'Текст' })).body;
        const c = (await addQuestion(event, organizer, { ...choiceQ })).body;
        const f = (await addQuestion(event, organizer, { kind: 'checkbox', label: 'Флажок' })).body;
        const user = await createUser();
        const keep = await createUser();
        const version = await formVersion(event);
        const answers = [{ question: t.id, value: 'Текст' }, { question: c.id, value: c.options[0].id }, { question: f.id, value: true }];
        const reg = (await register(event, user, { formVersion: version, answers })).body;
        await register(event, keep, { formVersion: version, answers });
        const res = await request(app).delete(`${api}/auth/me`).set('Authorization', user.auth).send({ password: 'secret123' });
        expect(res.status).toBe(204);
        expect(await RegistrationAnswer.count({ where: { registrationId: reg.id } })).toBe(0);
        expect(await RegistrationAnswer.count({ where: { eventId: event.id } })).toBe(3);
    });
});

describe('ограничения базы данных', () => {
    it('ровно одно значение, связь вопроса и регистрации одного мероприятия, уникальность пары', async () => {
        const { organizer, event } = await setup();
        const q = (await addQuestion(event, organizer, { kind: 'checkbox', label: 'Флажок' })).body;
        const other = await createEvent({ organizerId: organizer.id });
        const foreignQ = await RegistrationQuestion.create({ eventId: other.id, kind: 'text', label: 'Чужой вопрос' });
        const user = await createUser();
        const reg = (await register(event, user, { formVersion: await formVersion(event) })).body;
        // имя нарушенного ограничения PostgreSQL
        const violated = (promise) => promise.then(() => null, (e) => (e.parent || e.original)?.constraint);
        const insert = (values) => sequelize.query(
            `INSERT INTO registration_answers (registration_id, event_id, question_id, text_value, option_id, checked)
             VALUES (:registrationId, :eventId, :questionId, :text, :option, :checked)`,
            { replacements: { registrationId: reg.id, eventId: event.id, questionId: q.id, text: null, option: null, checked: null, ...values } }
        );
        // ответ «false» сохранен при записи, повтор пары запрещен
        expect(await violated(insert({ checked: false }))).toBe('registration_answers_unique');
        await RegistrationAnswer.destroy({ where: { registrationId: reg.id } });
        expect(await violated(insert({}))).toBe('registration_answers_one_value');
        expect(await violated(insert({ checked: true, text: 'и текст' }))).toBe('registration_answers_one_value');
        expect(await violated(insert({ questionId: foreignQ.id, text: 'чужой' }))).toBe('registration_answers_question_fkey');
        expect(await violated(insert({ eventId: other.id, questionId: foreignQ.id, text: 'чужой' }))).toBe('registration_answers_registration_fkey');
        await insert({ checked: false });
        expect((await RegistrationAnswer.findOne({ where: { registrationId: reg.id } })).checked).toBe(false);
    });
});

describe('гонки', () => {
    const ROUNDS = 8;

    it('первая регистрация одновременно с добавлением обязательного вопроса: успешно только одно из двух', async () => {
        for (let i = 0; i < ROUNDS; i += 1) {
            const { organizer, event } = await setup();
            const user = await createUser();
            const [reg, q] = await Promise.all([
                register(event, user, { formVersion: 1 }),
                addQuestion(event, organizer, { kind: 'text', label: 'Обязательный', required: true })
            ]);
            if (reg.status === 201) {
                expect(q.status).toBe(409);
                expect(q.body.error.code).toBe('QUESTION_LOCKED');
            } else {
                expect(reg.body.error.code).toBe('FORM_CHANGED');
                expect(q.status).toBe(201);
            }
            expect(await seatsConsistent(event)).toBe(true);
        }
    });

    it('изменение формулировки одновременно с записью: запись по старой формулировке не проходит молча', async () => {
        for (let i = 0; i < ROUNDS; i += 1) {
            const { organizer, event } = await setup();
            const q = (await addQuestion(event, organizer, { kind: 'text', label: 'Исходная' })).body;
            const user = await createUser();
            const [reg, edit] = await Promise.all([
                register(event, user, { formVersion: 2, answers: [{ question: q.id, value: 'ответ' }] }),
                patchQuestion(event, q, organizer, { label: 'Измененная' })
            ]);
            const succeeded = [reg.status === 201, edit.status === 200];
            expect(succeeded.filter(Boolean)).toHaveLength(1);
            if (reg.status !== 201) {
                expect(reg.body.error.code).toBe('FORM_CHANGED');
                expect((await Event.findByPk(event.id)).seatsTaken).toBe(0);
            } else {
                expect(edit.body.error.code).toBe('QUESTION_LOCKED');
            }
        }
    });

    it('правка ответов одновременно с отменой участия: без ошибок сервера, отмененную запись не правят', async () => {
        for (let i = 0; i < ROUNDS; i += 1) {
            const { organizer, event } = await setup();
            const q = (await addQuestion(event, organizer, { kind: 'text', label: 'Вопрос' })).body;
            const user = await createUser();
            const reg = (await register(event, user, { formVersion: 2, answers: [{ question: q.id, value: 'до' }] })).body;
            const [edit, cancelled] = await Promise.all([
                putAnswers(reg.id, user, { formVersion: 2, answers: [{ question: q.id, value: 'после' }] }),
                cancel(reg.id, user)
            ]);
            expect(cancelled.status).toBe(200);
            const answer = await RegistrationAnswer.findOne({ where: { registrationId: reg.id } });
            if (edit.status === 200) {
                expect(answer.textValue).toBe('после');
            } else {
                expect(edit.body.error.code).toBe('REGISTRATION_CANCELLED');
                expect(answer.textValue).toBe('до');
            }
            expect(await seatsConsistent(event)).toBe(true);
        }
    });
});

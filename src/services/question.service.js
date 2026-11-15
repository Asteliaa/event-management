const crypto = require('crypto');
const { Op, QueryTypes } = require('sequelize');
const { sequelize, Event, Registration, RegistrationQuestion, RegistrationAnswer, WaitlistEntry, WaitlistAnswer } = require('../models');
const { assertCanManageEvent, canManageEvent } = require('./access');
const eventService = require('./event.service');
const ApiError = require('../utils/ApiError');

// Вопросы регистрационной формы (К1).
//
// Правила:
// - вопросами управляют владелец мероприятия и администратор; менять набор можно до начала
//   и не у отмененного мероприятия;
// - до 10 действующих (не скрытых) вопросов;
// - до фиксации вопрос меняется свободно и может быть удален;
// - вопрос фиксируется (locked_at) первой регистрацией мероприятия: существующие – в момент этой регистрации,
//   добавленные позже – сразу при создании; после этого нельзя менять
//   тип, формулировку и варианты, делать обязательным и удалять; можно менять подсказку и порядок,
//   снимать обязательность и скрывать (окончательно). Фиксация не зависит от числа ответов
//   и не снимается при отменах, удалении аккаунтов и очистке ответов;
// - после первой регистрации мероприятия (events.form_locked_at) новые вопросы только необязательные;
// - любое изменение набора увеличивает events.form_version; запись и правка ответов сверяют версию
//   в той же транзакции, где строка мероприятия заблокирована, поэтому изменение формы и запись
//   выполняются по очереди.

const MAX_ACTIVE = RegistrationQuestion.MAX_ACTIVE;
const MAX_TOTAL = RegistrationQuestion.MAX_TOTAL;

const order = [['position', 'ASC'], ['id', 'ASC']];

const validationError = (details) => new ApiError(422, 'Ошибка валидации данных', { details });

const newOptionId = () => `o${crypto.randomBytes(4).toString('hex')}`;

// Строка мероприятия под блокировкой: FOR UPDATE – для изменения формы, FOR SHARE – для правки ответов
const lockEvent = async (eventId, transaction, mode = 'UPDATE') => {
    const event = await Event.findByPk(eventId, { transaction, lock: transaction.LOCK[mode] });
    if (!event) throw ApiError.notFound('Мероприятие не найдено');
    return event;
};

const activeQuestions = (eventId, transaction) => RegistrationQuestion.findAll({
    where: { eventId, hiddenAt: null }, order, transaction
});

const allQuestions = (eventId, transaction) => RegistrationQuestion.findAll({ where: { eventId }, order, transaction });

const formOf = (event, questions) => ({
    formVersion: event.formVersion,
    questions: questions.filter((q) => !q.isHidden).map((q) => q.toPublicJSON())
});

const formChanged = (event, questions) => new ApiError(409,
    'Форма регистрации изменилась: проверьте ответы и подтвердите еще раз', {
        code: 'FORM_CHANGED',
        extra: { form: formOf(event, questions) }
    });

// Версия формы, которую видел пользователь. Без версии запись проходит, только если вопросов нет:
// так запись в один клик остается, а появившиеся вопросы нельзя пропустить
const assertFormVersion = (event, questions, formVersion) => {
    if (formVersion === undefined ? questions.length > 0 : formVersion !== event.formVersion) {
        throw formChanged(event, questions);
    }
};

const bumpVersion = (event, transaction) => sequelize.query(
    'UPDATE events SET form_version = form_version + 1 WHERE id = :id',
    { replacements: { id: event.id }, transaction }
);

const assertFormEditable = (event) => {
    if (event.status === 'cancelled') {
        throw ApiError.conflict('Мероприятие отменено: вопросы формы больше не меняются', 'QUESTIONS_LOCKED');
    }
    if (event.startsAt && event.startsAt.getTime() <= Date.now()) {
        throw ApiError.conflict('Мероприятие уже началось: вопросы формы больше не меняются', 'QUESTIONS_LOCKED');
    }
};

const questionLocked = (message) => ApiError.conflict(message, 'QUESTION_LOCKED');

const answersCounts = async (eventId, transaction) => {
    const rows = await sequelize.query(
        `SELECT question_id, count(*)::int AS count FROM registration_answers WHERE event_id = :eventId GROUP BY question_id`,
        { replacements: { eventId }, type: QueryTypes.SELECT, transaction }
    );
    return new Map(rows.map((r) => [String(r.question_id), r.count]));
};

// Варианты при правке незафиксированного вопроса: переданный id сохраняется, новые получают id
const buildOptions = (input, current = []) => {
    const known = new Set(current.map((o) => o.id));
    const unknown = input.findIndex((o) => o.id && !known.has(o.id));
    if (unknown !== -1) throw validationError([{ field: `body.options.${unknown}.id`, message: 'Такого варианта у вопроса нет' }]);
    return input.map((o) => ({ id: o.id || newOptionId(), label: o.label }));
};

// --- чтение ---

// Форма мероприятия. Всем – действующие вопросы опубликованного мероприятия (черновик – только
// управляющим) и formVersion. Управляющим – еще скрытые вопросы, фиксация и число ответов.
// Пользователю без активной регистрации – подстановка ответов из последней отмененной регистрации
// на те же нескрытые вопросы (они зафиксированы, значит не менялись); подтверждает он их сам.
// Если после этой отмены пользователь стоял в листе ожидания и вышел (или очередь закрылась), его ответы
// удалены вместе с записью очереди – тогда подстановки нет: удаленные ответы не возвращаются (К2)
const list = async (eventId, user) => {
    const event = await eventService.findOrFail(eventId, user);
    const questions = await allQuestions(eventId);
    const result = formOf(event, questions);
    if (canManageEvent(user, event)) {
        const counts = await answersCounts(eventId);
        return {
            ...result,
            formLocked: Boolean(event.formLockedAt),
            managed: questions.map((q) => q.toManagerJSON(counts.get(String(q.id)) || 0))
        };
    }
    if (user) result.prefill = await prefillFor(event, user, questions);
    return result;
};

const prefillFor = async (event, user, questions) => {
    const active = await Registration.count({ where: { eventId: event.id, userId: user.id, status: { [Op.ne]: 'cancelled' } } });
    if (active) return [];
    const last = await Registration.findOne({
        where: { eventId: event.id, userId: user.id, status: 'cancelled' },
        order: [['createdAt', 'DESC'], ['id', 'DESC']]
    });
    if (!last) return [];
    const laterEnded = await WaitlistEntry.count({
        where: { eventId: event.id, userId: user.id, status: ['left', 'closed'], endedAt: { [Op.gt]: last.cancelledAt } }
    });
    if (laterEnded) return [];
    const byId = new Map(questions.filter((q) => !q.isHidden && q.isLocked).map((q) => [String(q.id), q]));
    const answers = await RegistrationAnswer.findAll({ where: { registrationId: last.id } });
    return answers
        .filter((a) => {
            const q = byId.get(String(a.questionId));
            return q && (q.kind !== 'choice' || q.optionLabel(a.optionId) !== undefined);
        })
        .map((a) => ({ question: String(a.questionId), value: a.value }));
};

// --- изменение набора вопросов ---

const create = (eventId, user, data) => sequelize.transaction(async (transaction) => {
    const event = await lockEvent(eventId, transaction);
    assertCanManageEvent(user, event);
    assertFormEditable(event);
    const questions = await allQuestions(eventId, transaction);
    if (questions.filter((q) => !q.isHidden).length >= MAX_ACTIVE) {
        throw new ApiError(422, `Не больше ${MAX_ACTIVE} действующих вопросов`, { code: 'QUESTIONS_LIMIT' });
    }
    if (questions.length >= MAX_TOTAL) {
        throw new ApiError(422, `Не больше ${MAX_TOTAL} вопросов вместе со скрытыми`, { code: 'QUESTIONS_LIMIT' });
    }
    if (event.formLockedAt && data.required) {
        throw questionLocked('На мероприятие уже есть регистрации: новый вопрос может быть только необязательным');
    }
    const position = questions.reduce((max, q) => Math.max(max, q.position), -1) + 1;
    const question = await RegistrationQuestion.create({
        eventId,
        position,
        kind: data.kind,
        label: data.label,
        help: data.help ?? '',
        required: Boolean(data.required),
        options: data.kind === 'choice' ? buildOptions(data.options) : [],
        // у мероприятия уже есть регистрации – вопрос зафиксирован сразу при создании
        lockedAt: event.formLockedAt ? new Date() : null
    }, { transaction });
    await bumpVersion(event, transaction);
    return question.toManagerJSON(0);
});

const findQuestion = async (event, questionId, transaction) => {
    const question = await RegistrationQuestion.findOne({ where: { id: questionId, eventId: event.id }, transaction });
    if (!question) throw ApiError.notFound('Вопрос не найден');
    return question;
};

const STRUCTURE = ['kind', 'label', 'options'];

const update = (eventId, questionId, user, data) => sequelize.transaction(async (transaction) => {
    const event = await lockEvent(eventId, transaction);
    assertCanManageEvent(user, event);
    assertFormEditable(event);
    const question = await findQuestion(event, questionId, transaction);
    if (question.isHidden) throw questionLocked('Вопрос скрыт: изменить его нельзя');

    if (question.isLocked) {
        const blocked = STRUCTURE.filter((k) => data[k] !== undefined);
        if (blocked.length) {
            throw new ApiError(409, 'На вопрос уже есть регистрации: тип, формулировку и варианты менять нельзя', {
                code: 'QUESTION_LOCKED',
                details: blocked.map((k) => ({ field: `body.${k}`, message: 'Поле нельзя изменить' }))
            });
        }
    }
    if (data.required === true && !question.required && (question.isLocked || event.formLockedAt)) {
        throw questionLocked('На мероприятие уже есть регистрации: сделать вопрос обязательным нельзя');
    }

    const kind = data.kind ?? question.kind;
    if (kind === 'choice' && data.options === undefined && question.kind !== 'choice') {
        throw validationError([{ field: 'body.options', message: 'Для выбора нужны от 2 до 10 вариантов' }]);
    }
    if (kind !== 'choice' && data.options !== undefined) {
        throw validationError([{ field: 'body.options', message: 'Варианты задаются только для вопроса с выбором' }]);
    }

    const changes = {};
    if (data.kind !== undefined) changes.kind = kind;
    if (data.label !== undefined) changes.label = data.label;
    if (data.help !== undefined) changes.help = data.help;
    if (data.required !== undefined) changes.required = data.required;
    if (data.options !== undefined) changes.options = buildOptions(data.options, question.options);
    else if (data.kind !== undefined && kind !== 'choice') changes.options = [];
    if (data.hidden) changes.hiddenAt = new Date();

    question.set(changes);
    if (question.changed()) {
        await question.save({ transaction });
        await bumpVersion(event, transaction);
    }
    const counts = await answersCounts(eventId, transaction);
    return question.toManagerJSON(counts.get(String(question.id)) || 0);
});

// Порядок: передаются все действующие вопросы в нужном порядке; скрытые остаются после них
const reorder = (eventId, user, { ids }) => sequelize.transaction(async (transaction) => {
    const event = await lockEvent(eventId, transaction);
    assertCanManageEvent(user, event);
    assertFormEditable(event);
    const questions = await allQuestions(eventId, transaction);
    const active = questions.filter((q) => !q.isHidden);
    const activeIds = new Set(active.map((q) => String(q.id)));
    if (ids.length !== active.length || new Set(ids).size !== ids.length || !ids.every((id) => activeIds.has(id))) {
        throw validationError([{ field: 'body.ids', message: 'Передайте все действующие вопросы мероприятия ровно по одному разу' }]);
    }
    const hidden = questions.filter((q) => q.isHidden).map((q) => String(q.id));
    const positions = [...ids, ...hidden];
    await sequelize.query(
        `UPDATE registration_questions q SET position = x.position, updated_at = now()
         FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS x(id bigint, position smallint)
         WHERE q.id = x.id AND q.event_id = :eventId AND q.position <> x.position`,
        { replacements: { eventId, rows: JSON.stringify(positions.map((id, position) => ({ id, position }))) }, transaction }
    );
    await bumpVersion(event, transaction);
    const counts = await answersCounts(eventId, transaction);
    const fresh = await allQuestions(eventId, transaction);
    return fresh.map((q) => q.toManagerJSON(counts.get(String(q.id)) || 0));
});

// Удаление – только незафиксированного вопроса (до первой регистрации после его появления)
const remove = (eventId, questionId, user) => sequelize.transaction(async (transaction) => {
    const event = await lockEvent(eventId, transaction);
    assertCanManageEvent(user, event);
    assertFormEditable(event);
    const question = await findQuestion(event, questionId, transaction);
    if (question.isLocked) {
        throw ApiError.conflict('На вопрос уже есть регистрации: удалить его нельзя, его можно скрыть', 'QUESTION_HAS_ANSWERS');
    }
    await question.destroy({ transaction });
    await bumpVersion(event, transaction);
});

// --- ответы ---

// Проверка ответов по действующим вопросам. Возвращает строки для registration_answers.
// Ошибки – по каждому вопросу: field = answers.<id вопроса>
const normalizeAnswers = (questions, answers = []) => {
    const byId = new Map(questions.map((q) => [String(q.id), q]));
    const given = new Map();
    const details = [];
    for (const a of answers) {
        const q = byId.get(a.question);
        if (!q) {
            details.push({ field: `answers.${a.question}`, message: 'Такого вопроса в форме нет' });
        } else if (q.isHidden) {
            details.push({ field: `answers.${a.question}`, message: 'Вопрос больше не задается' });
        } else {
            given.set(a.question, a.value);
        }
    }
    const rows = [];
    for (const q of questions.filter((x) => !x.isHidden)) {
        const id = String(q.id);
        const value = given.get(id);
        const fail = (message) => details.push({ field: `answers.${id}`, message });
        if (q.kind === 'text') {
            if (value !== undefined && typeof value !== 'string') { fail('Ответ должен быть текстом'); continue; }
            const text = (value ?? '').trim();
            if (text.length > RegistrationQuestion.TEXT_MAX) { fail(`Ответ не длиннее ${RegistrationQuestion.TEXT_MAX} символов`); continue; }
            if (!text) { if (q.required) fail('Ответьте на обязательный вопрос'); continue; }
            rows.push({ questionId: q.id, textValue: text });
        } else if (q.kind === 'choice') {
            if (value === undefined || value === '') { if (q.required) fail('Выберите вариант'); continue; }
            if (typeof value !== 'string' || q.optionLabel(value) === undefined) { fail('Такого варианта нет'); continue; }
            rows.push({ questionId: q.id, optionId: value });
        } else {
            if (value !== undefined && typeof value !== 'boolean') { fail('Ответ на флажок – true или false'); continue; }
            if (q.required && value !== true) { fail('Отметьте обязательный флажок'); continue; }
            // у необязательного флажка «не отмечено» хранится как false
            rows.push({ questionId: q.id, checked: value === true });
        }
    }
    if (details.length) throw validationError(details);
    return rows;
};

// Первая регистрация после появления вопросов фиксирует их структуру; первая регистрация
// мероприятия – и всю форму (дальше новые вопросы только необязательные)
const lockForm = async (eventId, transaction) => {
    const replacements = { eventId };
    await sequelize.query(
        `UPDATE registration_questions SET locked_at = now() WHERE event_id = :eventId AND locked_at IS NULL AND hidden_at IS NULL`,
        { replacements, transaction }
    );
    await sequelize.query(
        'UPDATE events SET form_locked_at = now() WHERE id = :eventId AND form_locked_at IS NULL',
        { replacements, transaction }
    );
};

// Где хранятся ответы: у регистрации (К1) или у записи листа ожидания (К2). Правила проверки
// и сохранения общие – normalizeAnswers и saveAnswers, отдельной реализации для очереди нет
const ANSWER_STORES = {
    registration: { model: RegistrationAnswer, key: 'registrationId' },
    waitlist: { model: WaitlistAnswer, key: 'entryId' }
};

// Проверка ответов при записи или постановке в очередь: версия формы (без версии – только если вопросов нет)
// и значения по действующим вопросам. Возвращает строки ответов
const checkAnswers = async (event, { formVersion, answers }, transaction, { strictVersion = false } = {}) => {
    const questions = await allQuestions(event.id, transaction);
    const active = questions.filter((q) => !q.isHidden);
    if (strictVersion) {
        if (formVersion !== event.formVersion) throw formChanged(event, active);
    } else {
        assertFormVersion(event, active, formVersion);
    }
    return { rows: normalizeAnswers(questions, answers), active };
};

// Сохранение ответов владельца (регистрации или записи очереди). replace – правка: прежние ответы
// на действующие вопросы заменяются, ответы на скрытые вопросы остаются как были.
// Ответы фиксируют форму (lockForm)
const saveAnswers = async (store, ownerId, event, { rows, active }, transaction, { replace = false } = {}) => {
    const { model, key } = ANSWER_STORES[store];
    if (replace && active.length) {
        await model.destroy({ where: { [key]: ownerId, questionId: active.map((q) => q.id) }, transaction });
    }
    await lockForm(event.id, transaction);
    if (rows.length) {
        await model.bulkCreate(rows.map((r) => ({ ...r, [key]: ownerId, eventId: event.id })), { transaction });
    }
};

// Ответы при записи. Строка мероприятия уже заблокирована бронью места (reserveSeat)
const applyOnRegister = async (event, registration, data, transaction) => {
    await saveAnswers('registration', registration.id, event, await checkAnswers(event, data, transaction), transaction);
};

// Правка своих ответов: только владелец, активная регистрация, опубликованное мероприятие до начала.
// Закрытие приема регистраций и срок записи не мешают. Место, регистрация и напоминания не меняются.
// Ответы на скрытые вопросы остаются как были и не редактируются
// Правка ответов владельцем (регистрации или записи очереди) – общая часть.
// Порядок блокировок – как везде: сначала строка мероприятия (FOR SHARE: изменение формы FOR UPDATE ждет
// окончания правки и наоборот), затем строка владельца (FOR UPDATE: правка и отмена/выход выполняются по очереди)
const editAnswers = async ({ store, Model: OwnerModel, id, user, data, notFound, assertState }) => {
    await sequelize.transaction(async (transaction) => {
        const found = await OwnerModel.findByPk(id, { transaction, attributes: ['id', 'eventId', 'userId'] });
        if (!found) throw ApiError.notFound(notFound);
        if (String(found.userId) !== String(user.id)) throw ApiError.forbidden('Ответы может изменить только сам участник');
        const event = await lockEvent(found.eventId, transaction, 'SHARE');
        const owner = await OwnerModel.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        assertState(owner);
        if (event.status === 'cancelled') throw ApiError.conflict('Мероприятие отменено', 'EVENT_CANCELLED');
        if (!event.startsAt || event.startsAt.getTime() <= Date.now()) {
            throw ApiError.conflict('Мероприятие уже началось: ответы изменить нельзя', 'EVENT_STARTED');
        }
        const checked = await checkAnswers(event, data, transaction, { strictVersion: true });
        await saveAnswers(store, owner.id, event, checked, transaction, { replace: true });
    });
    return (await answersFor([id], undefined, store)).get(String(id)) || [];
};

const updateAnswers = (registrationId, user, data) => editAnswers({
    store: 'registration', Model: Registration, id: registrationId, user, data,
    notFound: 'Регистрация не найдена',
    assertState: (registration) => {
        if (registration.status === 'cancelled') throw ApiError.conflict('Регистрация отменена', 'REGISTRATION_CANCELLED');
    }
});

// Ответы регистраций с формулировками (включая скрытые вопросы – только в контексте этих ответов).
// display – значение для людей: текст, название варианта, «да»/«нет»
// store – registration (ответы регистраций) или waitlist (ответы записей листа ожидания)
const answersFor = async (ownerIds, transaction, store = 'registration') => {
    const map = new Map();
    if (!ownerIds.length) return map;
    const { model, key: ownerKey } = ANSWER_STORES[store];
    const rows = await model.findAll({
        where: { [ownerKey]: ownerIds },
        include: [{ association: 'question' }],
        order: [[{ model: RegistrationQuestion, as: 'question' }, 'position', 'ASC'], ['questionId', 'ASC']],
        transaction
    });
    for (const a of rows) {
        const q = a.question;
        const key = String(a.get(ownerKey));
        if (!map.has(key)) map.set(key, []);
        map.get(key).push({
            question: { id: String(q.id), kind: q.kind, label: q.label, ...(q.isHidden && { hidden: true }) },
            value: a.value,
            display: displayValue(q, a)
        });
    }
    return map;
};

const displayValue = (question, answer) => {
    if (question.kind === 'choice') return question.optionLabel(answer.optionId) ?? '';
    if (question.kind === 'checkbox') return answer.checked ? 'да' : 'нет';
    return answer.textValue;
};

// Число действующих вопросов по мероприятиям
const activeCounts = async (eventIds) => {
    if (!eventIds.length) return new Map();
    const rows = await sequelize.query(
        `SELECT event_id, count(*)::int AS count FROM registration_questions
         WHERE event_id IN (:eventIds) AND hidden_at IS NULL GROUP BY event_id`,
        { replacements: { eventIds }, type: QueryTypes.SELECT }
    );
    return new Map(rows.map((r) => [String(r.event_id), r.count]));
};

const withAnswers = async (owners, store = 'registration', transaction = undefined) => {
    const map = await answersFor(owners.map((r) => r.id), transaction, store);
    return owners.map((r) => ({ ...r.toJSON(), answers: map.get(String(r.id)) || [] }));
};

module.exports = {
    list, create, update, reorder, remove,
    applyOnRegister, updateAnswers, answersFor, withAnswers, activeCounts, allQuestions, displayValue, normalizeAnswers, formOf,
    checkAnswers, saveAnswers, editAnswers, lockEvent
};

const { Op, QueryTypes } = require('sequelize');
const { sequelize, Event, Registration, WaitlistEntry } = require('../models');
const ApiError = require('../utils/ApiError');
const questionService = require('./question.service');
const { canManageEvent } = require('./access');

// Лист ожидания (К2).
//
// Правила:
// - встать в очередь можно только на заполненное мероприятие с вместимостью, когда запись открыта во всем,
//   кроме мест: опубликовано, до начала, прием не на паузе, срок записи не истек;
// - нужно согласие на автоматическую запись (autoPromote: true): освободившееся место занимается сразу,
//   без подтверждения; ответы на вопросы формы проверяются по правилам К1 (общие normalizeAnswers и saveAnswers);
// - одна ожидающая запись на пользователя и мероприятие; повторная постановка после выхода – в конец очереди;
// - до продвижения у ожидающего нет доступа участника: ни ссылки подключения, ни чата, ни напоминаний;
// - продвижение (waitlist-core) – по порядку, в одной транзакции с освобождением места;
// - выход и закрытие очереди удаляют ответы очереди; они не подставляются при следующей записи.

const validationError = (details) => new ApiError(422, 'Ошибка валидации данных', { details });

const includeEvent = {
    association: 'event',
    attributes: ['id', 'title', 'type', 'startsAt', 'endsAt', 'coverUrl', 'status', 'capacity', 'seatsTaken',
        'registrationOpen', 'registrationDeadline', 'timezone', 'locationCity', 'locationOnline', 'formVersion'],
    include: [{ association: 'category', attributes: ['id', 'name', 'color'] }]
};

// Сколько ожидающих стоит впереди записей (все ожидающие, включая временно пропускаемых: порядок у них сохраняется)
const aheadOf = async (entries, transaction) => {
    const waiting = entries.filter((e) => e.status === 'waiting');
    if (!waiting.length) return new Map();
    const rows = await sequelize.query(
        `SELECT x.id, (SELECT count(*)::int FROM waitlist_entries w
                       WHERE w.event_id = x.event_id AND w.status = 'waiting' AND w.id < x.id) AS ahead
         FROM waitlist_entries x WHERE x.id IN (:ids)`,
        { replacements: { ids: waiting.map((e) => e.id) }, type: QueryTypes.SELECT, transaction }
    );
    return new Map(rows.map((r) => [String(r.id), r.ahead]));
};

const withQueueInfo = async (entries, transaction) => {
    const [ahead, items] = await Promise.all([aheadOf(entries, transaction), questionService.withAnswers(entries, 'waitlist', transaction)]);
    return items.map((e) => (ahead.has(e.id) ? { ...e, ahead: ahead.get(e.id) } : e));
};

// Почему встать в очередь нельзя (строка мероприятия уже заблокирована)
const assertCanJoin = (event) => {
    if (!event || event.status === 'draft') throw ApiError.notFound('Мероприятие не найдено');
    if (event.status === 'cancelled') throw ApiError.conflict('Мероприятие отменено', 'EVENT_CANCELLED');
    if (event.startsAt <= new Date()) throw ApiError.conflict('Мероприятие уже началось или прошло', 'EVENT_PAST');
    if (!event.registrationOpen) throw ApiError.conflict('Регистрация закрыта организатором', 'REGISTRATION_CLOSED');
    if (event.registrationDeadline && event.registrationDeadline <= new Date()) {
        throw ApiError.conflict('Срок регистрации истек', 'REGISTRATION_DEADLINE_PASSED');
    }
    if (event.capacity === null || event.seatsTaken < event.capacity) {
        throw ApiError.conflict('Свободные места есть: зарегистрируйтесь напрямую', 'SEATS_AVAILABLE');
    }
};

const alreadyWaiting = () => ApiError.conflict('Вы уже в листе ожидания этого мероприятия', 'ALREADY_WAITING');

// Постановка в очередь. Строка мероприятия блокируется FOR UPDATE: постановка, освобождение мест
// и продвижение выполняются по очереди, поэтому нельзя встать в очередь на мероприятие, где место
// только что освободилось, и нельзя встать дважды (дополнительно – частичный уникальный индекс)
const join = (eventId, user, { autoPromote, formVersion, answers } = {}) => sequelize.transaction(async (transaction) => {
    if (autoPromote !== true) {
        throw new ApiError(422, 'Подтвердите согласие на автоматическую запись при освобождении места', {
            code: 'CONSENT_REQUIRED',
            details: [{ field: 'body.autoPromote', message: 'Нужно согласие на автоматическую запись' }]
        });
    }
    const event = await Event.findByPk(eventId, { transaction, lock: transaction.LOCK.UPDATE });
    assertCanJoin(event);
    const registered = await Registration.count({
        where: { eventId, userId: user.id, status: { [Op.ne]: 'cancelled' } }, transaction
    });
    if (registered) throw ApiError.conflict('Вы уже зарегистрированы на это мероприятие', 'ALREADY_REGISTERED');
    if (await WaitlistEntry.count({ where: { eventId, userId: user.id, status: 'waiting' }, transaction })) throw alreadyWaiting();

    const checked = await questionService.checkAnswers(event, { formVersion, answers }, transaction);
    let entry;
    try {
        entry = await sequelize.transaction({ transaction }, (t) => WaitlistEntry.create({
            eventId, userId: user.id, consentAt: new Date(), formVersion: event.formVersion
        }, { transaction: t }));
    } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError') throw alreadyWaiting();
        throw err;
    }
    await questionService.saveAnswers('waitlist', entry.id, event, checked, transaction);
    const [item] = await withQueueInfo([entry], transaction);
    return item;
});

// Запись очереди с проверкой владельца и блокировками в общем порядке: мероприятие (FOR SHARE), затем запись
const lockOwnEntry = async (id, user, transaction) => {
    const found = await WaitlistEntry.findByPk(id, { transaction, attributes: ['id', 'eventId', 'userId'] });
    if (!found) throw ApiError.notFound('Запись в листе ожидания не найдена');
    if (String(found.userId) !== String(user.id)) throw ApiError.forbidden('Можно изменять только свою запись в листе ожидания');
    await Event.findByPk(found.eventId, { transaction, lock: transaction.LOCK.SHARE, attributes: ['id'] });
    return WaitlistEntry.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
};

const notWaiting = (entry) => {
    if (entry.status === 'promoted') {
        return ApiError.conflict('Место уже получено: вы зарегистрированы на мероприятие', 'WAITLIST_PROMOTED');
    }
    return ApiError.conflict('Вы больше не в листе ожидания', 'WAITLIST_NOT_WAITING');
};

// Выход из очереди: запись остается в истории (left), ответы очереди удаляются
const leave = async (id, user) => {
    await sequelize.transaction(async (transaction) => {
        const entry = await lockOwnEntry(id, user, transaction);
        if (entry.status === 'left') return;          // повторный выход (двойной клик) ничего не меняет
        if (entry.status !== 'waiting') throw notWaiting(entry);
        await entry.update({ status: 'left', endedAt: new Date() }, { transaction });
        await sequelize.query('DELETE FROM waitlist_answers WHERE entry_id = :id', { replacements: { id: entry.id }, transaction });
    });
    const [item] = await withQueueInfo([await WaitlistEntry.findByPk(id)]);
    return item;
};

// Правка ответов ожидающим – по тем же правилам, что правка ответов участником (К1)
const updateAnswers = (id, user, data) => questionService.editAnswers({
    store: 'waitlist', Model: WaitlistEntry, id, user, data,
    notFound: 'Запись в листе ожидания не найдена',
    assertState: (entry) => {
        if (entry.status !== 'waiting') throw notWaiting(entry);
    }
});

// Одна запись: владельцу, организатору мероприятия и администратору
const get = async (id, user) => {
    const entry = await WaitlistEntry.findByPk(id, { include: [includeEvent] });
    if (!entry) throw ApiError.notFound('Запись в листе ожидания не найдена');
    const event = await Event.findByPk(entry.eventId, { attributes: ['id', 'organizerId'] });
    if (String(entry.userId) !== String(user.id) && !canManageEvent(user, event)) {
        throw ApiError.forbidden('Запись в листе ожидания доступна ее владельцу, организатору и администратору');
    }
    const [item] = await withQueueInfo([entry]);
    return item;
};

// Мои записи. По умолчанию – ожидающие; status=all – вся история
const listMine = async (userId, { status = 'waiting' } = {}) => {
    const where = { userId };
    if (status !== 'all') where.status = status;
    const list = await WaitlistEntry.findAll({
        where, include: [includeEvent], order: [['createdAt', 'DESC'], ['id', 'DESC']]
    });
    const items = await withQueueInfo(list);
    const counts = await questionService.activeCounts([...new Set(list.map((e) => String(e.eventId)))]);
    return items.map((e) => ({ ...e, questionsCount: counts.get(String(e.event.id ?? e.event)) || 0 }));
};

// Очередь мероприятия (организатор-владелец и администратор): по порядку, с ответами.
// inactive – пользователь сейчас пропускается (заблокирован или деактивирован), его место в очереди сохранено
const listForEvent = async (eventId, user, { status = 'waiting' } = {}) => {
    const event = await Event.findByPk(eventId, { attributes: ['id', 'organizerId'] });
    if (!event) throw ApiError.notFound('Мероприятие не найдено');
    if (!canManageEvent(user, event)) throw ApiError.forbidden('Лист ожидания доступен организатору мероприятия и администратору');
    const where = { eventId };
    if (status !== 'all') where.status = status;
    const list = await WaitlistEntry.findAll({
        where,
        include: [{ association: 'user', attributes: ['id', 'name', 'email', 'status', 'blocked'] }],
        order: [['id', 'ASC']]
    });
    const items = await withQueueInfo(list);
    return items.map((e, i) => {
        const u = list[i].user;
        const inactive = Boolean(u && (u.status !== 'active' || u.blocked));
        return { ...e, ...(e.status === 'waiting' && { inactive }) };
    });
};

module.exports = { join, leave, updateAnswers, get, listMine, listForEvent };

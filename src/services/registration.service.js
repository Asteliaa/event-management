const { Op } = require('sequelize');
const { sequelize, Event, Registration, WaitlistEntry } = require('../models');
const ApiError = require('../utils/ApiError');
const reminderService = require('./reminder.service');
const notificationService = require('./notification.service');
const notify = require('../socket/notify');
const questionService = require('./question.service');
const { canManageEvent, isAdmin } = require('./access');
const waitlist = require('./waitlist-core');

// Одна регистрация – одно место. Счетчик events.seats_taken всегда равен числу активных
// (не cancelled) регистраций: он меняется только здесь, в одной транзакции с регистрацией или отменой

const includeEvent = {
    association: 'event',
    attributes: [
        'id', 'title', 'type', 'startsAt', 'endsAt', 'coverUrl', 'status', 'capacity', 'seatsTaken', 'categoryId',
        'organizerId', 'timezone', 'locationCity', 'locationVenue', 'locationOnline', 'locationUrl'
    ],
    include: [{ association: 'category', attributes: ['id', 'name', 'color'] }]
};

// Регистрация с мероприятием; ссылка подключения – только для активной регистрации опубликованного мероприятия
const withEvent = async (id, transaction) => {
    const registration = await Registration.findByPk(id, { include: [includeEvent], transaction });
    revealIfActive(registration);
    return registration;
};

// После завершения мероприятия ссылка участникам больше не показывается
function revealIfActive(registration) {
    const event = registration?.event;
    if (event && registration.status !== 'cancelled' && event.status === 'published' && event.phase !== 'finished') {
        registration.event.revealLink();
    }
    return registration;
}

// Бронирование места: условие «регистрация доступна и есть место» проверяется и счетчик увеличивается
// одним UPDATE. Строка мероприятия блокируется до конца транзакции, поэтому параллельные запросы
// выполняются по очереди и не превысят вместимость (дополнительно это гарантирует CHECK в схеме).
// Место не занимается напрямую, пока в листе ожидания есть тот, кому оно положено раньше (К2)
const reserveSeat = async (eventId, transaction) => {
    const [rows] = await sequelize.query(
        `UPDATE events SET seats_taken = seats_taken + 1, updated_at = now()
         WHERE id = :eventId AND status = 'published' AND registration_open
           AND starts_at > now() AND (registration_deadline IS NULL OR registration_deadline > now())
           AND (capacity IS NULL OR seats_taken < capacity)
           AND NOT ${waitlist.eligibleWaitingSql('events.id')}
         RETURNING id`,
        { replacements: { eventId }, transaction }
    );
    if (!rows.length) return null;
    return Event.findByPk(eventId, { transaction });
};

const releaseSeat = (eventId, transaction) => sequelize.query(
    'UPDATE events SET seats_taken = seats_taken - 1, updated_at = now() WHERE id = :eventId',
    { replacements: { eventId }, transaction }
);

// Причина, по которой бронирование не удалось
const explainFailure = async (eventId, user, transaction) => {
    const event = await Event.findByPk(eventId, { transaction });
    if (!event || event.status === 'draft') return ApiError.notFound('Мероприятие не найдено');
    if (event.status === 'cancelled') return ApiError.conflict('Мероприятие отменено', 'EVENT_CANCELLED');
    if (event.startsAt <= new Date()) return ApiError.conflict('Мероприятие уже началось или прошло', 'EVENT_PAST');
    if (!event.registrationOpen) return ApiError.conflict('Регистрация закрыта организатором', 'REGISTRATION_CLOSED');
    if (event.registrationDeadline && event.registrationDeadline <= new Date()) {
        return ApiError.conflict('Срок регистрации истек', 'REGISTRATION_DEADLINE_PASSED');
    }
    if (await WaitlistEntry.count({ where: { eventId, userId: user.id, status: 'waiting' }, transaction })) {
        return ApiError.conflict('Вы в листе ожидания: место будет занято автоматически, когда освободится', 'ALREADY_WAITING');
    }
    if (event.capacity === null || event.seatsTaken < event.capacity) {
        return ApiError.conflict('Освободившееся место достается первому в листе ожидания', 'WAITLIST_PRIORITY');
    }
    return ApiError.conflict('Свободных мест нет', 'NO_SEATS');
};

const alreadyRegistered = () => ApiError.conflict('Вы уже зарегистрированы на это мероприятие', 'ALREADY_REGISTERED');

// Регистрация: бронь места, новая запись регистрации, ответы на вопросы формы и автоматическое
// напоминание – одна транзакция. Повторная запись после отмены создает новую регистрацию с новыми
// ответами (прежние остаются у отмененной); две одновременные попытки не создадут две активные
// записи – их разделяет частичный уникальный индекс. Бронь блокирует строку мероприятия, поэтому
// изменение вопросов формы (тоже под блокировкой строки) и запись не пересекаются: если версия формы
// не совпала, транзакция откатывается и место не занимается (FORM_CHANGED)
const register = (eventId, user, { comment, formVersion, answers } = {}) => sequelize.transaction(async (transaction) => {
    const active = await Registration.count({
        where: { eventId, userId: user.id, status: { [Op.ne]: 'cancelled' } }, transaction
    });
    if (active) throw alreadyRegistered();

    const event = await reserveSeat(eventId, transaction);
    if (!event) throw await explainFailure(eventId, user, transaction);

    let registration;
    try {
        // вложенная транзакция (SAVEPOINT): ошибка UNIQUE не прерывает внешнюю транзакцию
        registration = await sequelize.transaction({ transaction }, (t) =>
            Registration.create({ eventId, userId: user.id, comment: comment ?? '' }, { transaction: t }));
    } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError') throw alreadyRegistered();
        throw err;
    }

    await questionService.applyOnRegister(event, registration, { formVersion, answers }, transaction);
    const reminder = await reminderService.createAuto(registration, event, transaction);
    const answerMap = await questionService.answersFor([registration.id], transaction);
    return { registration, event, reminder, answers: answerMap.get(String(registration.id)) || [] };
});

// Отмена: порядок блокировок общий для всего приложения – сначала строка мероприятия (FOR UPDATE:
// освобождение места и продвижение очереди), затем строка регистрации
const lockForCancel = async (id, transaction) => {
    const found = await Registration.findByPk(id, { transaction, attributes: ['id', 'eventId'] });
    if (!found) throw ApiError.notFound('Регистрация не найдена');
    const event = await Event.findByPk(found.eventId, {
        transaction, lock: transaction.LOCK.UPDATE, attributes: ['id', 'organizerId', 'status', 'startsAt', 'endsAt']
    });
    const registration = await Registration.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    return { registration, event };
};

const findOrFail = async (id, transaction) => {
    // FOR UPDATE: изменение и отмена одной регистрации выполняются по очереди
    const registration = await Registration.findByPk(id, { transaction, lock: transaction?.LOCK.UPDATE });
    if (!registration) throw ApiError.notFound('Регистрация не найдена');
    // строка регистрации заблокирована FOR UPDATE: планировщик напоминаний (FOR SHARE ... SKIP LOCKED)
    // пропускает ее напоминания, пока отмена не зафиксирована
    const event = await Event.findByPk(registration.eventId, {
        transaction, attributes: ['id', 'organizerId', 'status', 'startsAt', 'endsAt']
    });
    return { registration, event };
};

const isOwner = (user, registration) => String(registration.userId) === String(user.id);

// Кто действует с регистрацией: ее владелец, организатор мероприятия или администратор.
// Свою регистрацию пользователь отменяет как участник, даже если он администратор
const actorFor = (user, registration, event) => {
    if (isOwner(user, registration)) return 'user';
    if (isAdmin(user)) return 'admin';
    if (canManageEvent(user, event)) return 'organizer';
    return null;
};

const assertActor = (user, registration, event) => {
    const actor = actorFor(user, registration, event);
    if (!actor) throw ApiError.forbidden('Можно изменять только свою регистрацию');
    return actor;
};

const hasStarted = (event) => event.startsAt && event.startsAt.getTime() <= Date.now();

// Отмена: запись остается со статусом cancelled (история), место освобождается,
// ожидающие напоминания этой регистрации отменяются – в одной транзакции.
// Если регистрацию отменил организатор или администратор, участник получает уведомление с причиной.
// Возвращает id созданных уведомлений (отправляются после фиксации транзакции)
const cancelInTransaction = async (registration, actor, transaction, reason = null) => {
    if (registration.status === 'cancelled') return [];
    await releaseSeat(registration.eventId, transaction);
    await registration.update({
        status: 'cancelled', cancelledAt: new Date(), cancelledBy: actor, cancelReason: reason
    }, { transaction });
    await reminderService.cancelForRegistration(registration.id, 'registration_cancelled', transaction);
    if (actor === 'user') return [];
    return notificationService.createForUser({
        userId: registration.userId,
        type: 'registration_cancelled',
        eventId: registration.eventId,
        registrationId: registration.id,
        payload: { by: actor, reason },
        dedupKey: `registration:${registration.id}:cancelled`
    }, transaction);
};

// Отмена участия – только до начала мероприятия: после начала неявку отмечают посещением, а не отменой.
// Участник отменяет свою регистрацию без причины; организатор мероприятия и администратор – с причиной.
// Освободившееся место в той же транзакции достается первому подходящему в листе ожидания (К2)
const cancel = async (id, user, { reason } = {}) => {
    const ids = await sequelize.transaction(async (transaction) => {
        const { registration, event } = await lockForCancel(id, transaction);
        const actor = assertActor(user, registration, event);
        // повторная отмена (например, двойной клик) ничего не меняет
        if (registration.status === 'cancelled') return [];
        if (event.status === 'cancelled') throw ApiError.conflict('Мероприятие отменено', 'EVENT_CANCELLED');
        if (hasStarted(event)) {
            throw ApiError.conflict('Мероприятие уже началось: участие отменить нельзя, отметьте посещение', 'EVENT_STARTED');
        }
        if (actor !== 'user' && !reason) {
            throw new ApiError(422, 'Ошибка валидации данных', {
                details: [{ field: 'body.reason', message: 'Укажите причину отмены участия' }]
            });
        }
        const created = await cancelInTransaction(registration, actor, transaction, actor === 'user' ? null : reason);
        const promoted = await waitlist.promote(event.id, transaction);
        return [...created, ...promoted.notificationIds];
    });
    await notificationService.deliver(ids);
    const registration = await withEvent(id);
    // после отмены участия писать в чат нельзя: открытые соединения выходят из комнаты
    notify.revokeChat(registration.userId, registration.eventId, 'registration_cancelled');
    return registration;
};

// Изменение: участник меняет свой комментарий; отметку о посещении ставят и исправляют организатор
// мероприятия и администратор – с момента начала, только у активной регистрации и не у отмененного
// мероприятия. Отметка не меняет число занятых мест
const update = async (id, user, { attended, comment }) => {
    await sequelize.transaction(async (transaction) => {
        const { registration, event } = await findOrFail(id, transaction);
        assertActor(user, registration, event);
        if (registration.status === 'cancelled') throw ApiError.conflict('Регистрация отменена', 'REGISTRATION_CANCELLED');
        if (attended !== undefined) {
            if (!canManageEvent(user, event)) {
                throw ApiError.forbidden('Отметку о посещении ставит организатор мероприятия или администратор');
            }
            if (event.status === 'cancelled') throw ApiError.conflict('Мероприятие отменено', 'EVENT_CANCELLED');
            if (!hasStarted(event)) {
                throw ApiError.conflict('Посещение отмечается с момента начала мероприятия', 'EVENT_NOT_STARTED');
            }
            if (registration.attended !== attended) {
                registration.set({ attended, attendanceMarkedAt: new Date(), attendanceMarkedBy: user.id });
            }
        }
        if (comment !== undefined) {
            if (!isOwner(user, registration)) throw ApiError.forbidden('Комментарий может изменить только сам участник');
            registration.comment = comment;
        }
        await registration.save({ transaction });
    });
    return withEvent(id);
};

// Мои регистрации. По умолчанию – только активные; status=cancelled – история отмен, status=all – все
const listMine = async (userId, { when = 'all', status = 'active' } = {}) => {
    const where = { userId };
    if (status === 'active') where.status = { [Op.ne]: 'cancelled' };
    else if (status === 'cancelled') where.status = 'cancelled';
    const now = new Date();
    const eventWhere = when === 'upcoming' ? { startsAt: { [Op.gte]: now } }
        : when === 'past' ? { startsAt: { [Op.lt]: now } } : undefined;
    const list = await Registration.findAll({
        where,
        include: [{ ...includeEvent, where: eventWhere, required: true }],
        order: [[{ model: Event, as: 'event' }, 'startsAt', 'ASC'], ['createdAt', 'DESC'], ['id', 'DESC']]
    });
    // ответы участник видит только свои – в том числе на скрытые позже вопросы;
    // questionsCount – число действующих вопросов формы (есть ли что заполнить или изменить)
    const items = await questionService.withAnswers(list.map(revealIfActive));
    const counts = await questionService.activeCounts([...new Set(list.map((r) => String(r.eventId)))]);
    return items.map((r) => ({ ...r, questionsCount: counts.get(String(r.event.id ?? r.event)) || 0 }));
};

// Участники мероприятия (организатор-владелец или администратор). Email участников выдается
// только им; по умолчанию – все регистрации, включая отмененные (история)
const listForEvent = async (eventId, user, { status = 'all' } = {}) => {
    const event = await Event.findByPk(eventId, { attributes: ['id', 'organizerId'] });
    if (!event) throw ApiError.notFound('Мероприятие не найдено');
    if (!canManageEvent(user, event)) throw ApiError.forbidden('Список участников доступен организатору мероприятия и администратору');
    const where = { eventId };
    if (status === 'active') where.status = { [Op.ne]: 'cancelled' };
    else if (status === 'attended') Object.assign(where, { status: 'registered', attended: true });
    else if (status !== 'all') where.status = status;
    const list = await Registration.findAll({
        where,
        include: [{ association: 'user', attributes: ['id', 'name', 'email'] }],
        order: [['createdAt', 'ASC'], ['id', 'ASC']]
    });
    return questionService.withAnswers(list);
};

module.exports = { register, update, cancel, listMine, listForEvent, reserveSeat };

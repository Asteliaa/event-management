const { Op, QueryTypes } = require('sequelize');
const { sequelize, Event, Registration, WaitlistEntry, Announcement, Notification } = require('../models');
const ApiError = require('../utils/ApiError');
const notificationService = require('./notification.service');
const notify = require('../socket/notify');
const { canManageEvent } = require('./access');
const { normalizeHttpsUrl, pageKey, mentionsPage, hasForbiddenChars } = require('../utils/links');

// Объявления и ссылки на материалы (К3).
//
// Правила:
// - создают, изменяют и удаляют владелец мероприятия и администратор; участники и ожидающие только читают;
// - info – для участников или для участников и ожидающих; materials (1–5 ссылок) – только для активных участников;
//   тип и аудитория после публикации не меняются;
// - видимость проверяется при чтении по текущему статусу: активная регистрация – все объявления мероприятия,
//   ожидание в листе ожидания – только participants_and_waiting; отменившие, вышедшие, гости – ничего;
// - публикация и правка – у опубликованного мероприятия до 30 дней после окончания; у отмененного – нет;
// - не больше 5 созданий на мероприятие за 24 часа (удаленные тоже считаются) и не больше 100 неудаленных;
// - удаление мягкое и без восстановления: содержимое стирается; уведомление остается, но показывает только
//   «Объявление удалено»; прямой запрос удаленного – 410 тем, у кого был доступ, 404 – остальным;
// - уведомление announcement при публикации – тем, кто входит в аудиторию в момент фиксации; payload – id и тип;
// - событие Socket.IO announcement:changed – после фиксации и без содержимого: клиент сам перечитывает список.
//
// Порядок блокировок – как в К2: (пользователь) → мероприятие → регистрации и очередь → объявление.
// Создание блокирует мероприятие FOR UPDATE (лимит частоты и выбор получателей – по очереди с отменой
// мероприятия, отменой регистраций и продвижением). Правка и удаление – мероприятие FOR SHARE, затем объявление.

const { LIMITS } = Announcement;
const DAY = 864e5;

const validationError = (details) => new ApiError(422, 'Ошибка валидации данных', { details });

// Что пользователь может видеть: управляющий – все; активный участник – все; ожидающий – только для ожидающих
const accessOf = async (event, user, transaction) => {
    if (!user) return { manager: false, participant: false, waiting: false };
    if (canManageEvent(user, event)) return { manager: true, participant: false, waiting: false };
    const [participant, waiting] = await Promise.all([
        Registration.count({ where: { eventId: event.id, userId: user.id, status: { [Op.ne]: 'cancelled' } }, transaction }),
        WaitlistEntry.count({ where: { eventId: event.id, userId: user.id, status: 'waiting' }, transaction })
    ]);
    return { manager: false, participant: participant > 0, waiting: waiting > 0 };
};

const canSee = (access, announcement) => access.manager || access.participant || (access.waiting && announcement.forWaiting);

const findEvent = async (eventId, user, transaction, lock) => {
    const event = await Event.findByPk(eventId, { transaction, lock });
    if (!event || (event.status === 'draft' && !canManageEvent(user, event))) throw ApiError.notFound('Мероприятие не найдено');
    return event;
};

const assertManager = (user, event) => {
    if (!canManageEvent(user, event)) throw ApiError.forbidden('Объявления публикует организатор мероприятия или администратор');
};

// Публиковать и изменять можно у опубликованного мероприятия до 30 дней после окончания
const assertWritable = (event) => {
    if (event.status === 'cancelled') throw ApiError.conflict('Мероприятие отменено: объявления больше не публикуются', 'EVENT_CANCELLED');
    if (event.status !== 'published') throw ApiError.conflict('Объявления публикуются только у опубликованного мероприятия', 'EVENT_NOT_PUBLISHED');
    const end = event.endsAt || event.startsAt;
    if (end && end.getTime() + LIMITS.windowDays * DAY <= Date.now()) {
        throw ApiError.conflict(`Прошло больше ${LIMITS.windowDays} дней после окончания: объявления больше не публикуются`, 'ANNOUNCEMENT_WINDOW_CLOSED');
    }
};

// Закрытая ссылка подключения не должна попасть к ожидающим: ни в ссылках, ни в тексте, заголовке или подписи.
// Сравнение – по нормализованной странице (сервер и путь)
const privatePageOf = (event) => (event.locationOnline && event.locationUrl ? pageKey(event.locationUrl) : null);

// Проверка и нормализация содержимого до сохранения. Возвращает { title, body, links }
const prepareContent = ({ title, body, links }, { kind, audience }, event) => {
    const details = [];
    const fail = (field, message) => details.push({ field, message });
    for (const [field, value] of [['title', title], ['body', body]]) {
        if (hasForbiddenChars(value)) fail(`body.${field}`, 'Текст содержит управляющие или невидимые символы');
    }
    if (/[\r\n]/.test(title)) fail('body.title', 'Заголовок – одной строкой');
    const seen = new Set();
    const normalized = links.map((link, i) => {
        const result = normalizeHttpsUrl(link.url);
        if (result.error) fail(`body.links.${i}.url`, result.error);
        else if (seen.has(result.href)) fail(`body.links.${i}.url`, 'Этот адрес уже есть в объявлении');
        else seen.add(result.href);
        if (hasForbiddenChars(link.label) || /[\r\n]/.test(link.label)) fail(`body.links.${i}.label`, 'Подпись содержит недопустимые символы');
        return { url: result.href, label: link.label };
    });
    if (kind === 'materials' && links.length === 0) fail('body.links', 'К материалам добавьте хотя бы одну ссылку');
    const privatePage = audience === 'participants_and_waiting' ? privatePageOf(event) : null;
    if (privatePage) {
        const message = 'Ожидающие не должны получить закрытую ссылку подключения';
        if (mentionsPage(title, privatePage)) fail('body.title', message);
        if (mentionsPage(body, privatePage)) fail('body.body', message);
        links.forEach((link, i) => {
            if (pageKey(normalized[i].url || '') === privatePage || mentionsPage(link.url, privatePage)) fail(`body.links.${i}.url`, message);
            if (mentionsPage(link.label, privatePage)) fail(`body.links.${i}.label`, message);
        });
    }
    if (details.length) {
        const err = validationError(details);
        if (details.some((d) => d.message.startsWith('Ожидающие'))) err.code = 'PRIVATE_LINK_FORBIDDEN';
        throw err;
    }
    return { title, body, links: normalized };
};

// Комнаты Socket.IO, которым сообщается об изменении (без содержимого): участники в комнате мероприятия,
// организатор и администраторы, личные комнаты ожидающих (в комнату мероприятия они не входят)
const announceChanged = async (event) => {
    const waiting = await WaitlistEntry.findAll({ where: { eventId: event.id, status: 'waiting' }, attributes: ['userId'] });
    const rooms = [notify.rooms.event(String(event.id)), ...notify.eventStaffRooms(event), ...waiting.map((w) => notify.rooms.user(String(w.userId)))];
    notify.toRooms(rooms, 'announcement:changed', { eventId: String(event.id) });
};

// Уведомления получателям в момент фиксации (строка мероприятия заблокирована FOR UPDATE)
const notifyRecipients = async (announcement, author, transaction) => {
    const waiting = announcement.forWaiting ? `UNION ALL
         SELECT w.user_id, NULL FROM waitlist_entries w WHERE w.event_id = :eventId AND w.status = 'waiting'` : '';
    const rows = await sequelize.query(
        `INSERT INTO notifications (user_id, type, event_id, registration_id, payload, dedup_key)
         SELECT p.user_id, 'announcement', :eventId, p.registration_id, CAST(:payload AS jsonb), :dedupKey
         FROM (SELECT r.user_id, r.id AS registration_id FROM registrations r
               WHERE r.event_id = :eventId AND r.status <> 'cancelled'
               ${waiting}) p
         WHERE p.user_id <> :authorId
         ON CONFLICT (user_id, dedup_key) DO NOTHING
         RETURNING id`,
        {
            replacements: {
                eventId: announcement.eventId,
                authorId: author.id,
                // только id объявления и тип: заголовок, текст и ссылки в уведомление не попадают
                payload: JSON.stringify({ announcement: String(announcement.id), kind: announcement.kind }),
                dedupKey: `announcement:${announcement.id}`
            },
            type: QueryTypes.SELECT,
            transaction
        }
    );
    return rows.map((r) => r.id);
};

// --- чтение ---

const list = async (eventId, user) => {
    const event = await findEvent(eventId, user);
    const access = await accessOf(event, user);
    if (!access.manager && !access.participant && !access.waiting) {
        throw ApiError.forbidden('Объявления доступны участникам мероприятия');
    }
    const where = { eventId, deletedAt: null };
    if (!access.manager && !access.participant) where.audience = 'participants_and_waiting';
    const rows = await Announcement.findAll({ where, order: [['createdAt', 'DESC'], ['id', 'DESC']] });
    return rows.map((a) => a.toJSON());
};

// Одно объявление (переход из уведомления). Удаленное – 410 только тем, у кого был доступ: кто видит такие
// объявления сейчас или получил уведомление о нем; остальным – 404, как будто объявления нет
const get = async (id, user) => {
    const announcement = await Announcement.findByPk(id);
    const notFound = () => ApiError.notFound('Объявление не найдено');
    if (!announcement) throw notFound();
    const event = await Event.findByPk(announcement.eventId);
    if (!event || (event.status === 'draft' && !canManageEvent(user, event))) throw notFound();
    const access = await accessOf(event, user);
    let allowed = canSee(access, announcement);
    if (!allowed && announcement.isDeleted) {
        allowed = await Notification.count({ where: { userId: user.id, dedupKey: `announcement:${announcement.id}` } }) > 0;
    }
    if (!allowed) throw notFound();
    if (announcement.isDeleted) {
        throw new ApiError(410, 'Объявление удалено', { code: 'ANNOUNCEMENT_DELETED', extra: { announcement: announcement.toJSON() } });
    }
    return announcement.toJSON();
};

// --- изменение ---

const create = async (eventId, user, data) => {
    const result = await sequelize.transaction(async (transaction) => {
        const event = await findEvent(eventId, user, transaction, transaction.LOCK.UPDATE);
        assertManager(user, event);
        assertWritable(event);
        const kind = data.kind;
        const audience = data.audience || 'participants';
        if (kind === 'materials' && audience !== 'participants') {
            throw validationError([{ field: 'body.audience', message: 'Материалы публикуются только для активных участников' }]);
        }
        const content = prepareContent({ title: data.title, body: data.body, links: data.links || [] }, { kind, audience }, event);

        // лимит частоты – все созданные за 24 часа, включая удаленные; лимит неудаленных – отдельно
        const recent = await Announcement.findAll({
            where: { eventId, createdAt: { [Op.gt]: new Date(Date.now() - DAY) } },
            attributes: ['createdAt'], order: [['createdAt', 'ASC']], transaction
        });
        if (recent.length >= LIMITS.perDay) {
            const retryAfter = new Date(recent[recent.length - LIMITS.perDay].createdAt.getTime() + DAY);
            throw new ApiError(409, `Не больше ${LIMITS.perDay} объявлений за 24 часа`, {
                code: 'ANNOUNCEMENT_RATE_LIMIT', extra: { retryAfter }
            });
        }
        if (await Announcement.count({ where: { eventId, deletedAt: null }, transaction }) >= LIMITS.active) {
            throw ApiError.conflict(`Не больше ${LIMITS.active} объявлений у мероприятия`, 'ANNOUNCEMENTS_LIMIT');
        }
        const announcement = await Announcement.create({ eventId, authorId: user.id, kind, audience, ...content }, { transaction });
        const notificationIds = await notifyRecipients(announcement, user, transaction);
        return { announcement, event, notificationIds };
    });
    await notificationService.deliver(result.notificationIds);
    await announceChanged(result.event);
    return result.announcement.toJSON();
};

// Блокировки правки и удаления: мероприятие FOR SHARE, затем объявление FOR UPDATE
const lockForChange = async (id, user, transaction) => {
    const found = await Announcement.findByPk(id, { transaction, attributes: ['id', 'eventId'] });
    if (!found) throw ApiError.notFound('Объявление не найдено');
    const event = await Event.findByPk(found.eventId, { transaction, lock: transaction.LOCK.SHARE });
    if (!event || !canManageEvent(user, event)) {
        // посторонний не узнает, существует ли объявление
        if (event && event.status !== 'draft' && (await accessOf(event, user, transaction)).participant) {
            throw ApiError.forbidden('Объявления изменяет организатор мероприятия или администратор');
        }
        throw ApiError.notFound('Объявление не найдено');
    }
    const announcement = await Announcement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    return { event, announcement };
};

const update = async (id, user, data) => {
    const result = await sequelize.transaction(async (transaction) => {
        const { event, announcement } = await lockForChange(id, user, transaction);
        if (announcement.isDeleted) throw new ApiError(409, 'Объявление удалено', { code: 'ANNOUNCEMENT_DELETED' });
        const immutable = ['kind', 'audience'].filter((k) => data[k] !== undefined && data[k] !== announcement[k]);
        if (immutable.length) {
            throw validationError(immutable.map((k) => ({ field: `body.${k}`, message: 'Тип и аудиторию объявления изменить нельзя: удалите его и опубликуйте заново' })));
        }
        assertWritable(event);
        const content = prepareContent({
            title: data.title ?? announcement.title,
            body: data.body ?? announcement.body,
            links: data.links ?? announcement.links
        }, announcement, event);
        announcement.set(content);
        if (announcement.changed()) {
            announcement.editedAt = new Date();
            await announcement.save({ transaction });
        }
        return { event, announcement };
    });
    await announceChanged(result.event);
    return result.announcement.toJSON();
};

// Мягкое удаление без восстановления: содержимое стирается, служебные поля остаются (тип, аудитория, даты).
// Повторное удаление ничего не меняет
const remove = async (id, user) => {
    const event = await sequelize.transaction(async (transaction) => {
        const { event: e, announcement } = await lockForChange(id, user, transaction);
        if (announcement.isDeleted) return null;
        await announcement.update({ title: '', body: '', links: [], deletedAt: new Date(), deletedBy: user.id }, { transaction });
        return e;
    });
    if (event) await announceChanged(event);
};

module.exports = { list, get, create, update, remove };

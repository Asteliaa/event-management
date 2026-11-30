const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { Op, QueryTypes } = require('sequelize');
const { sequelize, User, Event } = require('../models');
const ApiError = require('../utils/ApiError');
const passwordReset = require('./password-reset.service');
const notify = require('../socket/notify');
const notificationService = require('./notification.service');
const waitlist = require('./waitlist-core');
const chat = require('./chat.service');

// Три разных действия с аккаунтом:
// 1. Блокировка (администратор) – обратимая мера: вход и запросы запрещены, данные не меняются.
// 2. Деактивация (сам пользователь или администратор) – обратимая: данные и регистрации сохраняются,
//    напоминания не отправляются, вход запрещен; деактивацию самим пользователем отменяет вход с паролем,
//    деактивацию администратором – только администратор.
// 3. Удаление – необратимая очистка идентифицирующих данных (см. anonymize), строка users остается,
//    чтобы история регистраций, мероприятий и чатов не удалялась каскадом.
// Во всех случаях token_version увеличивается: выданные JWT и открытые сокеты перестают действовать.

// FOR NO KEY UPDATE: изменения одного аккаунта выполняются по очереди, но не мешают вставке строк,
// ссылающихся на пользователя (внешний ключ берет FOR KEY SHARE). Иначе продвижение очереди
// (мероприятие → вставка регистрации → ключ пользователя) и удаление аккаунта (пользователь → мероприятия)
// взаимно блокировались бы
const lockUser = async (id, transaction) => {
    const user = await User.scope('withPassword').findByPk(id, { transaction, lock: transaction.LOCK.NO_KEY_UPDATE });
    if (!user || user.status === 'deleted') throw ApiError.notFound('Пользователь не найден');
    return user;
};

const assertNotSelf = (id, currentUser, message) => {
    if (String(id) === String(currentUser.id)) throw ApiError.badRequest(message);
};

const assertPassword = async (user, password) => {
    if (!password || !await bcrypt.compare(password, user.passwordHash)) {
        throw ApiError.badRequest('Пароль указан неверно');
    }
};

// --- блокировка и роль (администратор) ---
// Опубликованные незавершенные мероприятия пользователя, в том числе идущие
const activeEventsCount = async (id, transaction) => {
    const [{ count }] = await sequelize.query(
        `SELECT count(*)::int AS count FROM events
         WHERE organizer_id = :id AND status = 'published' AND coalesce(ends_at, starts_at) > now()`,
        { replacements: { id }, type: QueryTypes.SELECT, transaction }
    );
    return count;
};

const updateByAdmin = async (id, { role, blocked }, currentUser) => {
    assertNotSelf(id, currentUser, 'Нельзя изменить роль или заблокировать самого себя');
    const { user, unblocked } = await sequelize.transaction(async (transaction) => {
        const u = await lockUser(id, transaction);
        const changes = {};
        if (role !== undefined && role !== u.role) {
            // без роли организатора пользователь не может вести мероприятия: опубликованные незавершенные
            // (в том числе идущие) сначала передаются другому организатору или отменяются
            if (role === 'user') {
                const count = await activeEventsCount(u.id, transaction);
                if (count > 0) {
                    throw ApiError.conflict(
                        `У пользователя есть опубликованные незавершенные мероприятия (${count}): передайте их другому организатору или отмените`,
                        'ORGANIZER_HAS_ACTIVE_EVENTS'
                    );
                }
            }
            changes.role = role;
        }
        if (blocked !== undefined && blocked !== u.blocked) Object.assign(changes, { blocked, blockedAt: blocked ? new Date() : null });
        if (Object.keys(changes).length) {
            // смена роли или блокировка: старые токены и соединения с прежними правами завершаются
            changes.tokenVersion = u.tokenVersion + 1;
            await u.update(changes, { transaction });
        }
        return { user: u, unblocked: changes.blocked === false };
    });
    notify.disconnectUser(user.id);
    // снятие блокировки: свободное место в очередях, где пользователь ждет, достается по порядку (К2)
    if (unblocked) await waitlist.promoteForUser(user.id);
    return User.findByPk(user.id);
};

// --- деактивация ---
const deactivate = async (user, by, transaction) => {
    if (user.status === 'deactivated') return;
    await user.update({
        status: 'deactivated', deactivatedAt: new Date(), deactivatedBy: by, tokenVersion: user.tokenVersion + 1
    }, { transaction });
};

const deactivateSelf = async (userId, { password }) => {
    await sequelize.transaction(async (transaction) => {
        const user = await lockUser(userId, transaction);
        await assertPassword(user, password);
        await deactivate(user, 'user', transaction);
    });
    notify.disconnectUser(userId);
};

const deactivateByAdmin = async (id, currentUser) => {
    assertNotSelf(id, currentUser, 'Нельзя деактивировать самого себя');
    await sequelize.transaction(async (transaction) => deactivate(await lockUser(id, transaction), 'admin', transaction));
    notify.disconnectUser(id);
    return User.findByPk(id);
};

const reactivateByAdmin = async (id) => {
    const reactivated = await sequelize.transaction(async (transaction) => {
        const user = await lockUser(id, transaction);
        if (user.status !== 'deactivated') return false;
        await user.update({ status: 'active', deactivatedAt: null, deactivatedBy: null }, { transaction });
        return true;
    });
    // восстановленный пользователь снова участвует в очередях; чужие занятые места не отзываются (К2)
    if (reactivated) await waitlist.promoteForUser(id);
    return User.findByPk(id);
};

// --- удаление с обезличиванием ---
//
// Что очищается:
// - users: имя → «Удаленный пользователь», email и город → NULL, хеш пароля → случайный (вход невозможен),
//   роль → user, блокировка снимается, status = deleted, token_version + 1 (токены и сокеты недействительны);
// - сообщения чата (MongoDB, chat_messages): автор → «Удаленный пользователь», текст → «Сообщение удалено»
//   (текст мог содержать личные данные). Выполняется после фиксации транзакции PostgreSQL (общей транзакции
//   между базами нет); если MongoDB недоступна – при сверке после ее восстановления. До этого история чата
//   все равно показывает такие сообщения обезличенными (автор удален по данным PostgreSQL).
//   Прежняя таблица messages в PostgreSQL больше не пополняется, но ее строки обезличиваются так же;
// - registrations: комментарий очищается, ответы на вопросы формы удаляются; будущие активные регистрации отменяются (cancelled_by = system),
//   места освобождаются; прошедшие остаются в истории (статистика мероприятий не искажается);
// - reminders: ожидающие отменяются;
// - waitlist_entries: ожидающие записи закрываются (account_deleted), ответы очереди удаляются;
//   освободившиеся места в той же транзакции занимает очередь мероприятия (К2);
// - notifications и favorites пользователя удаляются;
// - черновики пользователя без регистраций удаляются.
// Что остается: строка users (id) как ссылка для истории, прошедшие и отмененные мероприятия организатора.
// В payload уведомлений других пользователей личных данных нет (там только id). Не покрываются:
// резервные копии БД и журналы внешних систем.
//
// Организатора с будущими опубликованными мероприятиями удалить нельзя, пока они не переданы или не отменены.
const anonymize = async (user, transaction) => {
    const id = user.id;
    const count = await activeEventsCount(id, transaction);
    if (count > 0) {
        throw ApiError.conflict(
            `У пользователя есть будущие опубликованные мероприятия (${count}): передайте их другому организатору или отмените`,
            'ORGANIZER_HAS_FUTURE_EVENTS'
        );
    }
    // действующие ссылки восстановления пароля больше не работают
    await passwordReset.revokeAll(id, transaction);

    // общий порядок блокировок: пользователь (уже заблокирован) → мероприятия по возрастанию id → регистрации и очередь.
    // Блокируются мероприятия, где у пользователя активная регистрация или ожидающая запись
    const touched = await sequelize.query(
        `SELECT event_id FROM registrations WHERE user_id = :id AND status = 'registered'
         UNION SELECT event_id FROM waitlist_entries WHERE user_id = :id AND status = 'waiting'`,
        { replacements: { id }, type: QueryTypes.SELECT, transaction }
    );
    await waitlist.lockEvents(touched.map((r) => r.event_id), transaction);
    await waitlist.close({ userId: id, reason: 'account_deleted' }, transaction);

    // будущие активные регистрации: отмена с освобождением мест (счетчик меняется в той же транзакции)
    const future = await sequelize.query(
        `UPDATE registrations r SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'system', updated_at = now()
         FROM events e
         WHERE r.event_id = e.id AND r.user_id = :id AND r.status = 'registered'
           AND e.status = 'published' AND e.starts_at > now()
         RETURNING r.id, r.event_id`,
        { replacements: { id }, type: QueryTypes.SELECT, transaction }
    );
    if (future.length) {
        await sequelize.query(
            `UPDATE events e SET seats_taken = e.seats_taken - c.seats, updated_at = now()
             FROM (SELECT event_id, count(*)::int AS seats FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS x(id bigint, event_id bigint)
                   GROUP BY event_id) c
             WHERE e.id = c.event_id`,
            { replacements: { rows: JSON.stringify(future) }, transaction }
        );
    }
    const q = (sql) => sequelize.query(sql, { replacements: { id, name: User.DELETED_NAME }, transaction });
    await q(`UPDATE registrations SET comment = '', updated_at = now() WHERE user_id = :id AND comment <> ''`);
    // ответы на вопросы формы удаляются полностью: текст, выбранные варианты и флажки.
    // Фиксация вопросов (locked_at) при этом сохраняется
    await q('DELETE FROM registration_answers WHERE registration_id IN (SELECT id FROM registrations WHERE user_id = :id)');
    await q('DELETE FROM waitlist_answers WHERE entry_id IN (SELECT id FROM waitlist_entries WHERE user_id = :id)');
    await q(`UPDATE reminders SET status = 'cancelled', cancel_reason = 'account_deleted', updated_at = now()
             WHERE user_id = :id AND status = 'pending'`);
    await q('DELETE FROM notifications WHERE user_id = :id');
    await q('DELETE FROM favorites WHERE user_id = :id');
    await q(`UPDATE messages SET author = :name, text = 'Сообщение удалено', deleted_at = now() WHERE user_id = :id`);
    // сообщения чата удаленных черновиков в MongoDB удаляются после фиксации (finishDeletion)
    const [removedDrafts] = await q(`DELETE FROM events e WHERE e.organizer_id = :id AND e.status = 'draft'
             AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id) RETURNING e.id`);
    await user.update({
        name: User.DELETED_NAME,
        email: null,
        city: null,
        passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 4),
        role: 'user',
        blocked: false,
        blockedAt: null,
        status: 'deleted',
        deletedAt: new Date(),
        deactivatedAt: null,
        deactivatedBy: null,
        tokenVersion: user.tokenVersion + 1
    }, { transaction });
    // освобожденные места – следующим в очередях (уведомления удаляемому не создаются: его очередь закрыта)
    const eventIds = [...new Set(future.map((r) => String(r.event_id)))].sort((a, b) => Number(a) - Number(b));
    const notificationIds = [];
    for (const eventId of eventIds) notificationIds.push(...(await waitlist.promote(eventId, transaction)).notificationIds);
    return { eventIds, notificationIds, removedDraftIds: removedDrafts.map((r) => String(r.id)) };
};

const finishDeletion = async (userId, { eventIds, notificationIds, removedDraftIds }) => {
    await notificationService.deliver(notificationIds);
    notify.disconnectUser(userId);
    await chat.afterAccountDeleted(userId);
    await chat.afterEventsDeleted(removedDraftIds);
    for (const eventId of eventIds) notify.revokeChat(userId, eventId, 'account_deleted');
};

const deleteSelf = async (userId, { password }) => {
    const eventIds = await sequelize.transaction(async (transaction) => {
        const user = await lockUser(userId, transaction);
        await assertPassword(user, password);
        return anonymize(user, transaction);
    });
    await finishDeletion(userId, eventIds);
};

const deleteByAdmin = async (id, currentUser) => {
    assertNotSelf(id, currentUser, 'Нельзя удалить самого себя');
    const result = await sequelize.transaction(async (transaction) => anonymize(await lockUser(id, transaction), transaction));
    await finishDeletion(id, result);
};

// Есть ли у пользователя будущие опубликованные мероприятия (для подсказки в интерфейсе)
const futureEventsCount = (userId) => Event.count({
    where: { organizerId: userId, status: 'published', startsAt: { [Op.gt]: new Date() } }
});

module.exports = {
    updateByAdmin, deactivateSelf, deactivateByAdmin, reactivateByAdmin, deleteSelf, deleteByAdmin, futureEventsCount
};

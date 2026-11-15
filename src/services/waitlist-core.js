const { Op, QueryTypes } = require('sequelize');
const { sequelize, Event, Registration, WaitlistEntry } = require('../models');
const reminderService = require('./reminder.service');
const notificationService = require('./notification.service');

// Ядро листа ожидания (К2): продвижение и закрытие очереди. Вызывается из всех мест, где освобождается
// место или меняются условия записи, поэтому не зависит от сервисов мероприятий и вопросов.
//
// Порядок блокировок (одинаковый везде, чтобы не было взаимных блокировок):
//   строка пользователя (только действия с аккаунтом) → строки мероприятий (FOR UPDATE, по возрастанию id)
//   → записи очереди и регистрации.
// Продвижение выполняется в транзакции, где строка мероприятия уже заблокирована FOR UPDATE,
// и в той же транзакции, что и освобождение места: место не «повисает» свободным между отменой и записью
// следующего, а прямая запись не может его перехватить.

// Кому место может достаться: активный незаблокированный пользователь без активной регистрации.
// Заблокированные и деактивированные пропускаются, но их запись и место в очереди сохраняются
const ELIGIBLE = `u.status = 'active' AND NOT u.blocked
    AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = w.event_id AND r.user_id = w.user_id AND r.status <> 'cancelled')`;

// Есть ли в очереди мероприятия тот, кому место положено раньше прямой записи (для reserveSeat)
const eligibleWaitingSql = (eventParam) => `EXISTS (SELECT 1 FROM waitlist_entries w JOIN users u ON u.id = w.user_id
    WHERE w.event_id = ${eventParam} AND w.status = 'waiting' AND ${ELIGIBLE})`;

// Место для продвижения: те же условия, что у прямой записи, – публикация, прием открыт (пауза
// организатора останавливает продвижение), срок записи не истек, мероприятие не началось, есть место
const takeSeat = async (eventId, transaction) => {
    const [rows] = await sequelize.query(
        `UPDATE events SET seats_taken = seats_taken + 1, updated_at = now()
         WHERE id = :eventId AND status = 'published' AND registration_open
           AND starts_at > now() AND (registration_deadline IS NULL OR registration_deadline > now())
           AND (capacity IS NULL OR seats_taken < capacity)
         RETURNING id`,
        { replacements: { eventId }, transaction }
    );
    return rows.length > 0;
};

// Продвижение очереди мероприятия: по порядку (id), пока есть места и подходящие ожидающие.
// Для каждого: регистрация, место, перенос ответов, автоматическое напоминание, запись promoted,
// уведомление waitlist_promoted (отправляется после фиксации – deliver).
// Возвращает { notificationIds, promoted: [{ userId, eventId, registrationId }] }
const promote = async (eventId, transaction) => {
    const result = { notificationIds: [], promoted: [] };
    let event = null;
    for (;;) {
        const [next] = await sequelize.query(
            `SELECT w.id, w.user_id FROM waitlist_entries w JOIN users u ON u.id = w.user_id
             WHERE w.event_id = :eventId AND w.status = 'waiting' AND ${ELIGIBLE}
             ORDER BY w.id LIMIT 1 FOR UPDATE OF w`,
            { replacements: { eventId }, type: QueryTypes.SELECT, transaction }
        );
        if (!next || !await takeSeat(eventId, transaction)) break;
        event = event || await Event.findByPk(eventId, { transaction });
        const registration = await Registration.create({ eventId, userId: next.user_id, comment: '' }, { transaction });
        const replacements = { entryId: next.id, registrationId: registration.id };
        await sequelize.query(
            `INSERT INTO registration_answers (registration_id, event_id, question_id, text_value, option_id, checked)
             SELECT :registrationId, event_id, question_id, text_value, option_id, checked
             FROM waitlist_answers WHERE entry_id = :entryId ORDER BY id`,
            { replacements, transaction }
        );
        await sequelize.query('DELETE FROM waitlist_answers WHERE entry_id = :entryId', { replacements, transaction });
        await sequelize.query(
            `UPDATE waitlist_entries SET status = 'promoted', registration_id = :registrationId, ended_at = now(), updated_at = now()
             WHERE id = :entryId`,
            { replacements, transaction }
        );
        await reminderService.createAuto(registration, event, transaction);
        result.notificationIds.push(...await notificationService.createForUser({
            userId: next.user_id,
            type: 'waitlist_promoted',
            eventId,
            registrationId: registration.id,
            payload: { entry: String(next.id) },
            dedupKey: `waitlist:${next.id}:promoted`
        }, transaction));
        result.promoted.push({ userId: String(next.user_id), eventId: String(eventId), registrationId: String(registration.id) });
    }
    return result;
};

// Закрытие ожидающих записей (по мероприятию или по пользователю): статус closed с причиной,
// ответы очереди удаляются. notifyUsers – уведомление waitlist_closed каждому
const close = async ({ eventId, userId, reason, notifyUsers = false }, transaction) => {
    const where = eventId !== undefined ? 'event_id = :eventId' : 'user_id = :userId';
    const rows = await sequelize.query(
        `UPDATE waitlist_entries SET status = 'closed', close_reason = :reason, ended_at = now(), updated_at = now()
         WHERE ${where} AND status = 'waiting'
         RETURNING id, user_id, event_id`,
        { replacements: { eventId: eventId ?? null, userId: userId ?? null, reason }, type: QueryTypes.SELECT, transaction }
    );
    if (!rows.length) return { entries: rows, notificationIds: [] };
    await sequelize.query('DELETE FROM waitlist_answers WHERE entry_id IN (:ids)', {
        replacements: { ids: rows.map((r) => r.id) }, transaction
    });
    const notificationIds = [];
    if (notifyUsers) {
        for (const r of rows) {
            notificationIds.push(...await notificationService.createForUser({
                userId: r.user_id, type: 'waitlist_closed', eventId: r.event_id,
                payload: { entry: String(r.id), reason }, dedupKey: `waitlist:${r.id}:closed`
            }, transaction));
        }
    }
    return { entries: rows, notificationIds };
};

// Строки мероприятий под блокировкой FOR UPDATE в порядке id (несколько мероприятий – всегда по возрастанию)
const lockEvents = async (eventIds, transaction) => {
    if (!eventIds.length) return [];
    const rows = await sequelize.query(
        'SELECT id FROM events WHERE id IN (:eventIds) ORDER BY id FOR UPDATE',
        { replacements: { eventIds }, type: QueryTypes.SELECT, transaction }
    );
    return rows.map((r) => r.id);
};

// Мероприятия, в очереди которых пользователь ждет
const waitingEventIds = async (userId, transaction) => (await sequelize.query(
    `SELECT DISTINCT event_id FROM waitlist_entries WHERE user_id = :userId AND status = 'waiting'`,
    { replacements: { userId }, type: QueryTypes.SELECT, transaction }
)).map((r) => r.event_id);

// Восстановление аккаунта (снятие блокировки, отмена деактивации): если в очередях, где пользователь ждет,
// есть свободное место, оно достается по порядку очереди. Чужие уже занятые места не отзываются.
// Отдельная транзакция после фиксации восстановления: строка пользователя здесь не блокируется
const promoteForUser = async (userId) => {
    const result = await sequelize.transaction(async (transaction) => {
        const ids = await lockEvents(await waitingEventIds(userId, transaction), transaction);
        const all = { notificationIds: [], promoted: [] };
        for (const id of ids) {
            const r = await promote(id, transaction);
            all.notificationIds.push(...r.notificationIds);
            all.promoted.push(...r.promoted);
        }
        return all;
    });
    await notificationService.deliver(result.notificationIds);
    return result.promoted;
};

// Планировщик: истек срок записи или мероприятие началось – очередь закрывается, ожидающие получают
// waitlist_closed. Строки, заблокированные другими транзакциями, пропускаются до следующего прохода
const closeExpired = async (now = new Date(), batch = 50) => {
    const ids = await sequelize.transaction(async (transaction) => {
        const events = await sequelize.query(
            `SELECT e.id, CASE WHEN e.starts_at <= :now THEN 'started' ELSE 'deadline' END AS reason
             FROM events e
             WHERE e.status = 'published'
               AND (e.starts_at <= :now OR (e.registration_deadline IS NOT NULL AND e.registration_deadline <= :now))
               AND EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.event_id = e.id AND w.status = 'waiting')
             ORDER BY e.id LIMIT :batch FOR UPDATE OF e SKIP LOCKED`,
            { replacements: { now, batch }, type: QueryTypes.SELECT, transaction }
        );
        const created = [];
        for (const e of events) {
            created.push(...(await close({ eventId: e.id, reason: e.reason, notifyUsers: true }, transaction)).notificationIds);
        }
        return created;
    });
    await notificationService.deliver(ids);
    return ids.length;
};

// Для карточки мероприятия: своя ожидающая запись (с числом ожидающих впереди) и размер очереди
const mineForEvent = async (eventId, userId) => {
    const entry = await WaitlistEntry.findOne({ where: { eventId, userId, status: 'waiting' } });
    if (!entry) return null;
    const ahead = await WaitlistEntry.count({ where: { eventId, status: 'waiting', id: { [Op.lt]: entry.id } } });
    return { id: String(entry.id), status: entry.status, joinedAt: entry.createdAt, ahead };
};

const waitingCount = (eventId) => WaitlistEntry.count({ where: { eventId, status: 'waiting' } });

module.exports = { mineForEvent, waitingCount, promote, close, lockEvents, waitingEventIds, promoteForUser, closeExpired, eligibleWaitingSql };

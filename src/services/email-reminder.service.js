const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');
const config = require('../config');
const mail = require('./mail.service');
const { formatEventMoment } = require('../utils/eventTime');

// Email-напоминания: outbox на таблице notifications (docs/email-reminders.md).
// Письмо никогда не отправляется внутри транзакции:
// 1) claim – короткая транзакция выбирает подходящие уведомления FOR UPDATE SKIP LOCKED, увеличивает email_attempts,
//    ставит email_last_attempt_at и фиксируется: другой проход не возьмет эти строки до истечения интервала между попытками;
// 2) письма отправляются после фиксации; 3) итог записывается отдельными обновлениями.

const claim = (now, { retryMs, maxAttempts, batch, maxAgeMs }) => sequelize.transaction(async (transaction) => {
    const rows = await sequelize.query(
        `SELECT n.id, u.email, u.name, e.id AS event_id, e.title, e.starts_at, e.timezone
         FROM notifications n
         JOIN users u ON u.id = n.user_id
         JOIN events e ON e.id = n.event_id
         JOIN registrations reg ON reg.id = n.registration_id
         WHERE n.type = 'reminder' AND n.email_sent_at IS NULL AND n.email_attempts < :maxAttempts
           AND (n.email_last_attempt_at IS NULL OR n.email_last_attempt_at <= CAST(:now AS timestamptz) - :retry * interval '1 millisecond')
           AND n.created_at > CAST(:now AS timestamptz) - :maxAge * interval '1 millisecond'
           AND u.email_reminders AND u.status = 'active' AND NOT u.blocked AND u.email IS NOT NULL
           AND e.status = 'published' AND e.starts_at > CAST(:now AS timestamptz)
           AND reg.status <> 'cancelled'
         ORDER BY n.id
         LIMIT :batch
         FOR UPDATE OF n SKIP LOCKED`,
        { replacements: { now, retry: retryMs, maxAge: maxAgeMs, maxAttempts, batch }, type: QueryTypes.SELECT, transaction }
    );
    if (!rows.length) return [];
    await sequelize.query(
        'UPDATE notifications SET email_attempts = email_attempts + 1, email_last_attempt_at = :now WHERE id IN (:ids)',
        { replacements: { now, ids: rows.map((r) => r.id) }, transaction }
    );
    return rows;
});

// Текст письма: название, время в поясе мероприятия и ссылка на карточку.
// Онлайн-ссылки подключения в письме нет: ее показывает только карточка мероприятия по правам доступа
const buildMessage = (row) => {
    const when = formatEventMoment(row.starts_at, row.timezone);
    return {
        to: row.email,
        subject: `Напоминание: «${row.title}» начнется ${when}`,
        text: [
            `Здравствуйте, ${row.name}!`,
            '',
            `Напоминаем: мероприятие «${row.title}» начнется ${when}.`,
            '',
            `Подробности: ${config.appUrl}/events/${row.event_id}`,
            '',
            'Письма-напоминания можно отключить в личном кабинете: профиль – настройки.'
        ].join('\n')
    };
};

const errorCode = (err) => String(err?.code || err?.name || 'SMTP_ERROR').slice(0, 100);

// Один проход: возвращает число отправленных и неудачных писем. Без настроенной почты ничего не делает
const runOnce = async (now = new Date(), options = config.emailReminders) => {
    if (!mail.isConfigured()) return { claimed: 0, sent: 0, failed: 0, skipped: true };
    const rows = await claim(now, options);
    let sent = 0;
    let failed = 0;
    for (const row of rows) {
        try {
            await mail.send(buildMessage(row));
            await sequelize.query(
                'UPDATE notifications SET email_sent_at = now(), email_last_error = NULL WHERE id = :id',
                { replacements: { id: row.id } }
            );
            sent += 1;
        } catch (err) {
            await sequelize.query(
                'UPDATE notifications SET email_last_error = :error WHERE id = :id',
                { replacements: { id: row.id, error: errorCode(err) } }
            );
            failed += 1;
        }
    }
    return { claimed: rows.length, sent, failed, skipped: false };
};

module.exports = { runOnce, claim, buildMessage };

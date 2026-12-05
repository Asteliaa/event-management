const config = require('../config');
const emailReminders = require('../services/email-reminder.service');
const { LOCK_KEYS, withAdvisoryLock } = require('./lock');
const { createPeriodicJob } = require('./periodic');

// Отдельный проход планировщика для писем-напоминаний (email-outbox: после фиксации уведомлений, со своим интервалом).
// Интервал между попытками одного письма – config.emailReminders.retryMs; без SMTP_HOST проход ничего не делает.
// Проход по таймеру выполняется под рекомендательной блокировкой LOCK_KEYS.emailOutbox
const runLocked = (now) => withAdvisoryLock(LOCK_KEYS.emailOutbox, () => emailReminders.runOnce(now));

const job = createPeriodicJob({
    name: 'письма-напоминания',
    lockKey: LOCK_KEYS.emailOutbox,
    run: () => emailReminders.runOnce(),
    onResult: ({ sent, failed }) => {
        if ((sent || failed) && !config.isTest) console.log(`Письма-напоминания: отправлено ${sent}, ошибок ${failed}`);
    }
});

const start = (intervalMs = config.emailReminders.intervalMs) => job.start(intervalMs);

module.exports = { start, runOnce: emailReminders.runOnce, runLocked, tick: job.tick };

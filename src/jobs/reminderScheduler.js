const config = require('../config');
const reminderService = require('../services/reminder.service');
const notificationService = require('../services/notification.service');
const waitlist = require('../services/waitlist-core');
const { LOCK_KEYS, withAdvisoryLock } = require('./lock');
const { createPeriodicJob } = require('./periodic');

// Планировщик напоминаний: раз в intervalMs в одной транзакции выбирает наступившие напоминания,
// записывает уведомления и помечает напоминания отправленными; после фиксации отправляет уведомления
// в личные комнаты пользователей (все вкладки) событием notification:new.
// Если пользователь не в сети или отправка в сокет не удалась, уведомление остается в истории.
// Тот же проход закрывает листы ожидания мероприятий, у которых истек срок записи или наступило начало (К2).
// Проход по таймеру выполняется под рекомендательной блокировкой LOCK_KEYS.reminders:
// при нескольких экземплярах backend его делает только один
const runOnce = async (now = new Date()) => {
    const ids = await reminderService.takeDue(now);
    await notificationService.deliver(ids);
    await waitlist.closeExpired(now);
    return ids.length;
};

// Проход под блокировкой: { skipped, result }
const runLocked = (now) => withAdvisoryLock(LOCK_KEYS.reminders, () => runOnce(now));

const job = createPeriodicJob({
    name: 'напоминания',
    lockKey: LOCK_KEYS.reminders,
    run: () => runOnce(),
    onResult: (sent) => {
        if (sent && !config.isTest) console.log(`Напоминаний отправлено: ${sent}`);
    }
});

const start = (intervalMs = config.reminders.intervalMs) => job.start(intervalMs);

module.exports = { start, runOnce, runLocked, tick: job.tick };

const config = require('../config');
const emailReminders = require('../services/email-reminder.service');

// Отдельный проход планировщика для писем-напоминаний (после фиксации уведомлений, со своим интервалом).
// Интервал между попытками одного письма – config.emailReminders.retryMs; без SMTP_HOST проход ничего не делает
const start = (intervalMs = config.emailReminders.intervalMs) => {
    let running = false;
    const tick = async () => {
        if (running) return;          // предыдущий проход еще не завершен
        running = true;
        try {
            const { sent, failed } = await emailReminders.runOnce();
            if ((sent || failed) && !config.isTest) console.log(`Письма-напоминания: отправлено ${sent}, ошибок ${failed}`);
        } catch (err) {
            console.error('Ошибка прохода писем-напоминаний:', err.message);
        } finally {
            running = false;
        }
    };
    const timer = setInterval(tick, intervalMs);
    timer.unref();
    tick();
    return () => clearInterval(timer);
};

module.exports = { start, runOnce: emailReminders.runOnce };

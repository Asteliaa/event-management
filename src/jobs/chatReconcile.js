const config = require('../config');
const mongo = require('../db/mongo');
const chat = require('../services/chat.service');

// Сверка чата (MongoDB) с PostgreSQL: при каждом (пере)подключении к MongoDB и по расписанию.
// Так удаления аккаунтов и мероприятий, зафиксированные в PostgreSQL, пока MongoDB была недоступна,
// применяются после ее восстановления
const run = async () => {
    if (!mongo.isAvailable()) return null;
    try {
        return await chat.reconcile();
    } catch (err) {
        console.error('Ошибка сверки чата:', err.message);
        return null;
    }
};

const start = (intervalMs = config.chat.reconcileIntervalMs) => {
    const unsubscribe = mongo.onStatus((available) => {
        if (available) run();
    });
    const timer = setInterval(run, intervalMs);
    timer.unref();
    run();
    return () => {
        clearInterval(timer);
        unsubscribe();
    };
};

module.exports = { start, run };

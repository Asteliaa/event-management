const config = require('../config');
const mongo = require('../db/mongo');
const chat = require('../services/chat.service');
const { LOCK_KEYS, withAdvisoryLock } = require('./lock');
const { createPeriodicJob } = require('./periodic');

// Сверка чата (MongoDB) с PostgreSQL: при каждом (пере)подключении к MongoDB и по расписанию.
// Так удаления аккаунтов и мероприятий, зафиксированные в PostgreSQL, пока MongoDB была недоступна,
// применяются после ее восстановления. Проход выполняется под рекомендательной блокировкой
// LOCK_KEYS.chatReconcile: при нескольких экземплярах backend сверку делает только один
const run = async () => {
    if (!mongo.isAvailable()) return null;
    return chat.reconcile();
};

const runLocked = () => withAdvisoryLock(LOCK_KEYS.chatReconcile, run);

const job = createPeriodicJob({ name: 'сверка чата', lockKey: LOCK_KEYS.chatReconcile, run });

const start = (intervalMs = config.chat.reconcileIntervalMs) => {
    const unsubscribe = mongo.onStatus((available) => {
        if (available) job.tick();
    });
    const stop = job.start(intervalMs);
    return async () => {
        unsubscribe();
        await stop();
    };
};

module.exports = { start, run, runLocked, tick: job.tick };

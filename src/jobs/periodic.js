const config = require('../config');
const { withAdvisoryLock } = require('./lock');

// Периодическая фоновая задача: проход раз в intervalMs под рекомендательной блокировкой PostgreSQL.
// - Пока предыдущий проход этого экземпляра не завершен, новый не начинается.
// - Если блокировку держит другой экземпляр, проход пропускается до следующего срабатывания таймера.
// - stop() останавливает таймер и возвращает промис, который завершится после текущего прохода
//   (нужно для корректного завершения процесса по SIGTERM)
const createPeriodicJob = ({ name, lockKey, run, onResult }) => {
    let current = null;

    const tick = () => {
        if (current) return current;
        current = (async () => {
            try {
                const { skipped, result } = await withAdvisoryLock(lockKey, run);
                if (!skipped && onResult) onResult(result);
                return { skipped, result };
            } catch (err) {
                if (!config.isTest) console.error(`Ошибка фоновой задачи «${name}»:`, err.message);
                return { skipped: false, result: null, error: err };
            } finally {
                current = null;
            }
        })();
        return current;
    };

    const start = (intervalMs) => {
        const timer = setInterval(tick, intervalMs);
        timer.unref();                // таймер не мешает завершению процесса
        tick();
        return async () => {
            clearInterval(timer);
            if (current) await current;
        };
    };

    return { tick, start, idle: () => current || Promise.resolve() };
};

module.exports = { createPeriodicJob };

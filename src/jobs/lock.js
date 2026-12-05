const { QueryTypes } = require('sequelize');
const { sequelize } = require('../db');

// Ключи рекомендательных блокировок (advisory lock) PostgreSQL для фоновых задач.
// У каждой задачи свой ключ: при нескольких экземплярах backend проход задачи в каждый момент
// выполняет только один экземпляр, а разные задачи друг другу не мешают
const LOCK_KEYS = {
    reminders: 7_310_001,     // напоминания и закрытие листов ожидания
    emailOutbox: 7_310_002,   // отправка писем-напоминаний (email-outbox)
    chatReconcile: 7_310_003  // сверка чата MongoDB с PostgreSQL
};

// Выполнить fn под блокировкой pg_try_advisory_lock(key).
// Блокировка сеансовая, поэтому взятие и снятие идут через одно соединение: его закрепляет служебная транзакция,
// сама работа fn выполняется в своих соединениях и транзакциях.
// Если блокировку держит другой экземпляр (или другой проход этого же), проход пропускается: { skipped: true }.
// При обрыве соединения PostgreSQL снимает сеансовую блокировку сам
const withAdvisoryLock = async (key, fn) => {
    const holder = await sequelize.transaction();
    try {
        const [{ locked }] = await sequelize.query('SELECT pg_try_advisory_lock(:key) AS locked', {
            replacements: { key }, type: QueryTypes.SELECT, transaction: holder
        });
        if (!locked) return { skipped: true, result: null };
        try {
            return { skipped: false, result: await fn() };
        } finally {
            await sequelize.query('SELECT pg_advisory_unlock(:key)', {
                replacements: { key }, type: QueryTypes.SELECT, transaction: holder
            });
        }
    } finally {
        await holder.commit().catch(() => {});
    }
};

module.exports = { LOCK_KEYS, withAdvisoryLock };

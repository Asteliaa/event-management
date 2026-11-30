const { sequelize } = require('../db');
const mongo = require('../db/mongo');

// Проверка состояния (healthcheck Docker и Render).
// HTTP 200 – PostgreSQL отвечает: основная часть приложения работает. Состояние MongoDB (чат) сообщается
// отдельным полем mongo и на код ответа не влияет: без MongoDB недоступен только чат, перезапуск сервера не нужен.
// status: ok – обе базы доступны, degraded – недоступна только MongoDB, error – недоступна PostgreSQL (503)
module.exports = async (req, res) => {
    let up = false;
    try {
        await sequelize.query('SELECT 1');
        up = true;
    } catch {
        up = false;
    }
    const mongoUp = mongo.isAvailable();
    const status = !up ? 'error' : mongoUp ? 'ok' : 'degraded';
    res.status(up ? 200 : 503).json({
        status, db: up ? 'up' : 'down', mongo: mongoUp ? 'up' : 'down', uptime: Math.round(process.uptime())
    });
};

const { sequelize } = require('../db');
const mongo = require('../db/mongo');
const redis = require('../db/redis');
const config = require('../config');

// Проверки состояния процесса.
// /health – «процесс жив» (liveness): отвечает 200, пока процесс обрабатывает запросы, базы не опрашивает.
//   Используется healthcheck контейнера Docker и Render: недоступная база не должна приводить к перезапуску процесса.
// /ready – готовность (readiness): состояние PostgreSQL (db), MongoDB (mongo, только чат) и Redis (redis).
//   200 – PostgreSQL отвечает, основная часть приложения работает; 503 – нет PostgreSQL.
//   MongoDB и Redis на код ответа не влияют: без MongoDB недоступен только чат, без Redis экземпляр работает
//   локально (Socket.IO и лимиты в памяти). redis: disabled – REDIS_URL не задан.
//   status: ok – все настроенные хранилища доступны, degraded – недоступна MongoDB или Redis, error – нет PostgreSQL
const health = (req, res) => {
    res.json({ status: 'ok', instance: config.instanceId, uptime: Math.round(process.uptime()) });
};

const pingPostgres = async () => {
    try {
        await sequelize.query('SELECT 1');
        return true;
    } catch {
        return false;
    }
};

const ready = async (req, res) => {
    const dbUp = await pingPostgres();
    const mongoUp = mongo.isAvailable();
    const redisState = redis.state();
    const degraded = !mongoUp || redisState === 'down';
    const status = !dbUp ? 'error' : degraded ? 'degraded' : 'ok';
    res.status(dbUp ? 200 : 503).json({
        status,
        db: dbUp ? 'up' : 'down',
        mongo: mongoUp ? 'up' : 'down',
        redis: redisState,
        instance: config.instanceId,
        uptime: Math.round(process.uptime())
    });
};

module.exports = { health, ready };

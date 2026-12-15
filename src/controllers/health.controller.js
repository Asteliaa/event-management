const { sequelize } = require('../db')
const mongo = require('../db/mongo')
const redis = require('../db/redis')
const config = require('../config')

const health = (req, res) => {
  res.json({ status: 'ok', instance: config.instanceId, uptime: Math.round(process.uptime()) })
}

const pingPostgres = async () => {
  try {
    await sequelize.query('SELECT 1')
    return true
  } catch {
    return false
  }
}

const ready = async (req, res) => {
  const dbUp = await pingPostgres()
  const mongoUp = mongo.isAvailable()
  const redisState = redis.state()
  const degraded = !mongoUp || redisState === 'down'
  const status = !dbUp ? 'error' : degraded ? 'degraded' : 'ok'
  res.status(dbUp ? 200 : 503).json({
    status,
    db: dbUp ? 'up' : 'down',
    mongo: mongoUp ? 'up' : 'down',
    redis: redisState,
    instance: config.instanceId,
    uptime: Math.round(process.uptime())
  })
}

module.exports = { health, ready }

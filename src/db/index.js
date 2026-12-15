const { Sequelize } = require('sequelize')
const pg = require('pg')
const config = require('../config')
const logger = require('../logger')

pg.defaults.parseInt8 = false

const options = {
  dialect: 'postgres',
  logging: config.db.logging ? (sql) => logger.debug(sql) : false,
  define: { underscored: true },
  pool: { max: 10, min: 0, idle: 10_000 },
  dialectOptions: config.db.ssl ? { ssl: { require: true, rejectUnauthorized: false } } : {}
}

const sequelize = config.db.url ? new Sequelize(config.db.url, options) : new Sequelize(options)

const describeTarget = (url = config.db.url) => {
  if (!url) return '(DATABASE_URL не задан)'
  const u = new URL(url)
  return `${u.hostname}:${u.port || 5432}${u.pathname}`
}

const connect = async () => {
  if (!config.db.url) throw new Error('Не задана переменная окружения DATABASE_URL')
  await sequelize.authenticate()
  logger.info(`PostgreSQL connected: ${describeTarget()}`)
  return sequelize
}

module.exports = { sequelize, connect, describeTarget }

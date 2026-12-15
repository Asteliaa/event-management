const http = require('node:http')
const config = require('./src/config')
const { connect: connectDB, sequelize } = require('./src/db')
const app = require('./src/app')
const createSocketServer = require('./src/socket')
const reminderScheduler = require('./src/jobs/reminderScheduler')
const emailReminders = require('./src/jobs/emailReminders')
const migrator = require('./src/db/migrator')
const mongo = require('./src/db/mongo')
const redis = require('./src/db/redis')
const chatReconcile = require('./src/jobs/chatReconcile')
const { createShutdown } = require('./src/shutdown')
const { listen } = require('./src/listen')
const logger = require('./src/logger')
const { installProcessHandlers } = require('./src/processErrors')

let shutdownHandler = null

const start = async () => {
  if (!config.jwt.secret) throw new Error('Не задана переменная окружения JWT_SECRET')
  if (!config.ticket.secret) throw new Error('Не задана переменная окружения TICKET_SECRET')
  await connectDB()
  const pending = await migrator.pending()
  if (pending.length) {
    throw new Error(`Не применены миграции: ${pending.map((m) => m.name).join(', ')}. Выполните npm run db:migrate`)
  }
  mongo.start()
  const server = http.createServer(app)
  const io = createSocketServer(server)
  const stopJobs = [reminderScheduler.start(), emailReminders.start(), chatReconcile.start()]
  await listen(server, config.port, config.host)
  logger.info(`Сервер ${config.instanceId}: http://localhost:${config.port}/api/v1, документация: http://localhost:${config.port}/api/docs`)

  const shutdown = shutdownHandler = createShutdown({
    server,
    io,
    stopJobs,
    closers: [() => sequelize.close(), () => mongo.close(), () => redis.close()],
    timeoutMs: config.shutdownTimeoutMs
  })
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

if (require.main === module) {
  installProcessHandlers({ getShutdown: () => shutdownHandler })
  start().catch((err) => {
    logger.error('Ошибка запуска', { error: err.message })
    process.exit(1)
  })
}

module.exports = app

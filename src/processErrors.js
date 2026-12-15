const logger = require('./logger')

const installProcessHandlers = ({ getShutdown, proc = process, exit = process.exit }) => {
  const handle = (event) => (error) => {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`Необработанная ошибка процесса (${event})`, { error: message, stack: error instanceof Error ? error.stack : undefined })
    const shutdown = getShutdown()
    if (shutdown) shutdown(event, 1)
    else exit(1)
  }
  proc.on('unhandledRejection', handle('unhandledRejection'))
  proc.on('uncaughtException', handle('uncaughtException'))
}

module.exports = { installProcessHandlers }

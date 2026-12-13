const logger = require('./logger')

// Необработанные ошибки процесса: запись в журнал и корректное завершение (createShutdown) с кодом 1,
// чтобы платформа перезапустила экземпляр. До запуска сервера завершать корректно нечего – выход сразу.
// getShutdown возвращает функцию завершения или null (сервер еще не запущен)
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

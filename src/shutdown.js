const logger = require('./logger')
const createShutdown = ({ server, io, stopJobs = [], closers = [], timeoutMs, exit = process.exit, log = (message) => logger.info(message) }) => {
  let closing = null

  const run = async () => {
    server.close()
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections()
    await Promise.allSettled(stopJobs.map((stop) => stop()))
    if (io) await new Promise((resolve) => { io.close(() => resolve()) })
    await Promise.allSettled(closers.map((close) => close()))
  }

  return (signal, code = 0) => {
    if (closing) return closing
    log(`Получен ${signal}: корректное завершение (не дольше ${timeoutMs} мс)`)
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs)
      timer.unref()
    })
    closing = Promise.race([run().then(() => 'done'), timeout]).then((result) => {
      clearTimeout(timer)
      if (result === 'timeout') {
        logger.error('Завершение не уложилось во время ожидания: процесс завершается принудительно')
        exit(1)
      } else {
        log('Завершение выполнено')
        exit(code)
      }
      return result
    })
    return closing
  }
}

module.exports = { createShutdown }

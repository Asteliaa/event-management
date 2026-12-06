const logger = require('./logger')
// Корректное завершение процесса по SIGTERM/SIGINT (docker stop, Ctrl+C, перезапуск на Render).
// Порядок:
// 1) HTTP-сервер перестает принимать новые соединения, простаивающие keep-alive соединения закрываются;
// 2) таймеры фоновых задач останавливаются, текущие проходы дожидаются завершения (иначе блокировка
//    и начатая транзакция оборвались бы на середине);
// 3) закрывается Socket.IO (клиенты переподключатся к другому экземпляру);
// 4) закрываются соединения с PostgreSQL, MongoDB и Redis.
// Все шаги ограничены по времени timeoutMs: если что-то зависло, процесс завершается с кодом 1
const createShutdown = ({ server, io, stopJobs = [], closers = [], timeoutMs, exit = process.exit, log = (message) => logger.info(message) }) => {
  let closing = null

  const run = async () => {
    server.close()
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections()
    await Promise.allSettled(stopJobs.map((stop) => stop()))
    if (io) await new Promise((resolve) => { io.close(() => resolve()) })
    await Promise.allSettled(closers.map((close) => close()))
  }

  // code – код выхода при успешном завершении: 0 для сигнала, 1 при завершении из-за необработанной ошибки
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

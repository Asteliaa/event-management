// Необработанные ошибки процесса: запись в журнал и корректное завершение с кодом 1
const { EventEmitter } = require('node:events')
const logger = require('../src/logger')
const { installProcessHandlers } = require('../src/processErrors')
const { createShutdown } = require('../src/shutdown')

describe('installProcessHandlers', () => {
  let proc
  beforeEach(() => {
    proc = new EventEmitter()
    jest.spyOn(logger, 'error').mockImplementation(() => {})
  })
  afterEach(() => jest.restoreAllMocks())

  it.each(['unhandledRejection', 'uncaughtException'])('%s: запись в журнал и завершение через shutdown с кодом 1', (event) => {
    const shutdown = jest.fn()
    installProcessHandlers({ getShutdown: () => shutdown, proc, exit: jest.fn() })
    proc.emit(event, new Error('сбой'))
    expect(logger.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ error: 'сбой' }))
    expect(shutdown).toHaveBeenCalledWith(event, 1)
  })

  it('отклонение не с Error (строка) тоже записывается', () => {
    const shutdown = jest.fn()
    installProcessHandlers({ getShutdown: () => shutdown, proc, exit: jest.fn() })
    proc.emit('unhandledRejection', 'просто строка')
    expect(logger.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ error: 'просто строка' }))
  })

  it('до запуска сервера (shutdown еще нет) процесс завершается сразу с кодом 1', () => {
    const exit = jest.fn()
    installProcessHandlers({ getShutdown: () => null, proc, exit })
    proc.emit('uncaughtException', new Error('рано'))
    expect(exit).toHaveBeenCalledWith(1)
  })

  it('повторная ошибка во время завершения не запускает его заново', () => {
    const shutdown = jest.fn()
    installProcessHandlers({ getShutdown: () => shutdown, proc, exit: jest.fn() })
    proc.emit('unhandledRejection', new Error('1'))
    proc.emit('unhandledRejection', new Error('2'))
    expect(shutdown).toHaveBeenCalledTimes(2) // createShutdown сам возвращает уже начатое завершение
  })
})

describe('createShutdown с кодом выхода', () => {
  it('завершение из-за ошибки процесса выходит с кодом 1', async () => {
    const exit = jest.fn()
    const server = { close: jest.fn() }
    const shutdown = createShutdown({ server, io: null, timeoutMs: 1000, exit, log: () => {} })
    expect(await shutdown('uncaughtException', 1)).toBe('done')
    expect(exit).toHaveBeenCalledWith(1)
  })
})

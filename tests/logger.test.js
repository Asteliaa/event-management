const { createLogger } = require('../src/logger')

const collect = (options) => {
  const lines = []
  const logger = createLogger({ instanceId: 'test-1', now: () => new Date('2026-01-02T03:04:05Z'), write: (level, line) => lines.push({ level, line }), ...options })
  return { logger, lines }
}

describe('логгер', () => {
  it('в production пишет одну строку JSON с instanceId', () => {
    const { logger, lines } = collect({ env: 'production' })
    logger.info('запуск', { port: 5000 })
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0].line)).toEqual({ time: '2026-01-02T03:04:05.000Z', level: 'info', instanceId: 'test-1', msg: 'запуск', port: 5000 })
  })

  it('в production не пишет debug', () => {
    const { logger, lines } = collect({ env: 'production' })
    logger.debug('отладка')
    expect(lines).toHaveLength(0)
  })

  it('в разработке пишет читаемый текст, ошибка со стеком', () => {
    const { logger, lines } = collect({ env: 'development' })
    logger.error('сбой', { err: new Error('boom') })
    expect(lines[0].level).toBe('error')
    expect(lines[0].line).toContain('ERROR [test-1] сбой')
    expect(lines[0].line).toContain('boom')
  })

  it('в production ошибка превращается в объект с сообщением', () => {
    const { logger, lines } = collect({ env: 'production' })
    logger.error('сбой', new Error('boom'))
    expect(JSON.parse(lines[0].line).err.message).toBe('boom')
  })

  it('в тестах вывод отключён, пока не задан LOG_LEVEL', () => {
    const { logger, lines } = collect({ env: 'test' })
    logger.error('тишина')
    expect(lines).toHaveLength(0)
    const loud = collect({ env: 'test', level: 'warn' })
    loud.logger.info('ниже порога')
    loud.logger.warn('виден')
    expect(loud.lines).toHaveLength(1)
  })
})

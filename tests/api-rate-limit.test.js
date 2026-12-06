// Общий лимит запросов на /api/v1 (API_RATE_LIMIT запросов за 15 минут на IP)
process.env.TEST_RATE_LIMIT = '1'
process.env.API_RATE_LIMIT = '5'
const request = require('supertest')
const app = require('../src/app')
const config = require('../src/config')

describe('Общий лимит запросов API', () => {
  it('значение берется из API_RATE_LIMIT, окно 15 минут', () => {
    expect(config.rateLimit.apiMax).toBe(5)
    expect(config.rateLimit.windowMs).toBe(15 * 60 * 1000)
  })

  it('после лимита возвращает 429 в общем формате ошибок', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).get('/api/v1/events')).status).not.toBe(429)
    }
    const res = await request(app).get('/api/v1/events')
    expect(res.status).toBe(429)
    expect(res.body).toEqual({
      error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов, повторите позже' }
    })
  })

  it('health и документация лимитом не затрагиваются', async () => {
    expect((await request(app).get('/health')).status).not.toBe(429)
  })
})

describe('Доверенные прокси', () => {
  it('по умолчанию один прокси (nginx в Compose)', () => {
    expect(config.trustProxy).toBe(1)
  })
})

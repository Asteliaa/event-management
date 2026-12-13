// Кеш помощника в Redis: ключ с TTL 10 минут, общий для экземпляров; при отказе Redis – в памяти. Нужен TEST_REDIS_URL
const { createClient } = require('redis')

const REDIS_URL = process.env.TEST_REDIS_URL
const describeRedis = REDIS_URL ? describe : describe.skip

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

describeRedis('Кеш помощника в Redis', () => {
  let redis
  let cache
  let admin

  beforeAll(async () => {
    process.env.REDIS_URL = REDIS_URL
    redis = require('../src/db/redis')
    cache = require('../src/assistant/cache')
    redis.start()
    for (let i = 0; i < 100 && !redis.isReady(); i += 1) await sleep(50)
    admin = createClient({ url: REDIS_URL })
    await admin.connect()
  })
  afterAll(async () => {
    await admin.del(await admin.keys('assistant:*'))
    await admin.close()
    await redis.close()
    delete process.env.REDIS_URL
  })

  it('ответ лежит в Redis с TTL не больше 10 минут и читается обратно', async () => {
    expect(redis.isReady()).toBe(true)
    const key = cache.keyFor(['ключ', 1])
    await cache.set(key, { reply: 'привет', events: [] })
    const ttl = await admin.ttl(key)
    expect(ttl).toBeGreaterThan(590)
    expect(ttl).toBeLessThanOrEqual(600)
    expect(await cache.get(key)).toEqual({ reply: 'привет', events: [] })
  })

  it('Redis недоступен – кеш работает в памяти и ничего не ломает', async () => {
    const key = cache.keyFor(['память'])
    await redis.close()
    expect(redis.isReady()).toBe(false)
    await cache.set(key, { a: 1 })
    expect(await cache.get(key)).toEqual({ a: 1 })
  })
})

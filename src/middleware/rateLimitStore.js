const { MemoryStore } = require('express-rate-limit')
const { RedisStore } = require('rate-limit-redis')
const redis = require('../db/redis')

class FallbackStore {
  constructor (prefix) {
    this.memory = new MemoryStore()
    this.prefix = prefix
    this.redisStore = null
    this.options = null
    this.localKeys = !redis.isEnabled()
  }

  initRedis () {
    if (!this.redisStore || !redis.isReady()) return
    this.redisStore.init(this.options).catch(() => {})
  }

  init (options) {
    this.options = options
    this.memory.init(options)
    if (!redis.isEnabled()) return
    this.redisStore = new RedisStore({
      prefix: this.prefix,
      sendCommand: (...args) => {
        const clients = redis.clients()
        if (!clients || !redis.isReady()) return Promise.reject(new Error('Redis недоступен'))
        return clients.pub.sendCommand(args)
      }
    })
    this.initRedis()
    redis.onStatus((ready) => {
      if (ready) this.initRedis()
    })
  }

  async route (method, ...args) {
    if (this.redisStore && redis.isReady()) {
      try {
        return await this.redisStore[method](...args)
      } catch {
      }
    }
    return this.memory[method](...args)
  }

  get (key) {
    return this.route('get', key)
  }

  increment (key) {
    return this.route('increment', key)
  }

  decrement (key) {
    return this.route('decrement', key)
  }

  resetKey (key) {
    return this.route('resetKey', key)
  }

  shutdown () {
    this.memory.shutdown()
  }
}

module.exports = { FallbackStore }

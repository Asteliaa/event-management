// Кеш ответов помощника на 10 минут: в Redis (общий для экземпляров backend), без Redis или при его отказе – в памяти процесса
const crypto = require('node:crypto')
const config = require('../config')
const redis = require('../db/redis')

const MAX_LOCAL = 500
const local = new Map()

const keyFor = (parts) => `assistant:${crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`

const get = async (key) => {
  if (redis.isReady()) {
    try {
      const raw = await redis.clients().pub.get(key)
      return raw ? JSON.parse(raw) : null
    } catch {
      // Redis оборвался – смотрим в памяти
    }
  }
  const hit = local.get(key)
  if (!hit) return null
  if (hit.expires < Date.now()) {
    local.delete(key)
    return null
  }
  return hit.value
}

const set = async (key, value) => {
  if (redis.isReady()) {
    try {
      await redis.clients().pub.set(key, JSON.stringify(value), { expiration: { type: 'EX', value: config.ai.cacheTtlSec } })
      return
    } catch {
      // запасной вариант ниже
    }
  }
  if (local.size >= MAX_LOCAL) local.delete(local.keys().next().value)
  local.set(key, { value, expires: Date.now() + config.ai.cacheTtlSec * 1000 })
}

const clearLocal = () => local.clear()

module.exports = { keyFor, get, set, clearLocal }

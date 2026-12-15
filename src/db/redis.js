const { createClient } = require('redis')
const config = require('../config')
const logger = require('../logger')

let pub = null
let sub = null
let wasReady = false
const listeners = new Set()

const log = (...args) => {
  logger.info(args.join(' '))
}

const describeTarget = (url = config.redis.url) => {
  if (!url) return '(REDIS_URL не задан)'
  try {
    const u = new URL(url)
    return `${u.hostname}:${u.port || 6379}${u.pathname}`
  } catch {
    return '(некорректный REDIS_URL)'
  }
}

const isEnabled = () => Boolean(pub)
const isReady = () => Boolean(pub && sub && pub.isReady && sub.isReady)

const state = () => {
  if (!pub) return 'disabled'
  return isReady() ? 'up' : 'down'
}

const notify = () => {
  const ready = isReady()
  if (ready === wasReady) return
  wasReady = ready
  log(ready ? `Redis connected: ${describeTarget()}` : 'Redis недоступен: экземпляр работает локально, идет переподключение')
  for (const fn of listeners) fn(ready)
}

const makeClient = (url) => {
  const client = createClient({
    url,
    socket: {
      connectTimeout: config.redis.connectTimeoutMs,
      reconnectStrategy: (retries) => Math.min(100 * 2 ** Math.min(retries, 10), config.redis.retryMaxMs)
    }
  })
  client.on('error', () => notify())
  client.on('ready', () => notify())
  client.on('end', () => notify())
  client.on('reconnecting', () => notify())
  return client
}

const createClients = (url) => {
  const p = makeClient(url)
  const s = p.duplicate()
  s.on('error', () => notify())
  s.on('ready', () => notify())
  s.on('end', () => notify())
  p.connect().catch(() => {})
  s.connect().catch(() => {})
  return { pub: p, sub: s }
}

const start = () => {
  if (pub || !config.redis.url) return isEnabled();
  ({ pub, sub } = createClients(config.redis.url))
  return true
}

const safePublisher = (client) => new Proxy(client, {
  get (target, prop) {
    if (prop === 'publish') return (...args) => target.publish(...args).catch(() => 0)
    const value = Reflect.get(target, prop, target)
    return typeof value === 'function' ? value.bind(target) : value
  }
})

const clients = () => (pub ? { pub, sub } : null)

const onStatus = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const closeClient = async (client) => {
  if (!client) return
  try {
    if (client.isOpen) await client.close()
  } catch {
    client.destroy()
  }
}

const close = async () => {
  const list = [pub, sub]
  pub = null
  sub = null
  wasReady = false
  await Promise.all(list.map(closeClient))
}

module.exports = {
  start, close, state, isEnabled, isReady, clients, createClients, safePublisher, onStatus, describeTarget, closeClient
}

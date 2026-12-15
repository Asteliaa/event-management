const os = require('node:os')
const mongoose = require('mongoose')
const config = require('../config')
const logger = require('../logger')

mongoose.set('bufferCommands', false)
mongoose.set('strictQuery', true)

const listeners = new Set()
let available = false
let retryTimer = null
let stopped = false

const log = (...args) => {
  logger.info(args.join(' '))
}

const describeTarget = (url = config.mongo.url) => {
  if (!url) return '(MONGO_URI не задан)'
  try {
    const u = new URL(url)
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`
  } catch {
    return '(некорректный MONGO_URI)'
  }
}

const setAvailable = (value) => {
  if (available === value) return
  available = value
  if (value || !stopped) log(value ? `MongoDB connected: ${describeTarget()}` : 'MongoDB недоступна: чат временно не работает')
  for (const fn of listeners) {
    try {
      fn(value)
    } catch (err) {
      logger.error('Ошибка обработчика состояния MongoDB', { error: err.message })
    }
  }
}

const conn = mongoose.connection
conn.on('connected', () => setAvailable(true))
conn.on('reconnected', () => setAvailable(true))
conn.on('disconnected', () => setAvailable(false))
conn.on('close', () => setAvailable(false))
conn.on('error', () => {})

const options = () => ({
  runtimeAdapters: { os },
  serverSelectionTimeoutMS: config.mongo.timeoutMs,
  socketTimeoutMS: 20_000,
  maxPoolSize: 10
})

const connect = async (url = config.mongo.url) => {
  if (!url) throw new Error('Не задана переменная окружения MONGO_URI')
  stopped = false
  await mongoose.connect(url, options())
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()))
  setAvailable(true)
  return conn
}

const start = () => {
  if (!config.mongo.url) {
    logger.warn('MONGO_URI не задан: чат мероприятий будет недоступен')
    return
  }
  const attempt = async () => {
    retryTimer = null
    try {
      await connect()
    } catch (err) {
      log(`Нет подключения к MongoDB (${describeTarget()}): ${err.message}. Повтор через ${config.mongo.retryMs} мс`)
      if (!stopped) {
        retryTimer = setTimeout(attempt, config.mongo.retryMs)
        retryTimer.unref()
      }
    }
  }
  attempt()
}

const close = async () => {
  stopped = true
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  await mongoose.disconnect()
  setAvailable(false)
}

const isAvailable = () => available && conn.readyState === 1

const onStatus = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

module.exports = { mongoose, connect, start, close, isAvailable, onStatus, describeTarget }

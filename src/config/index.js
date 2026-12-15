require('dotenv').config()
const brand = require('./brand')

const env = process.env.NODE_ENV || 'development'

const config = {
  env,
  isTest: env === 'test',
  isProd: env === 'production',
  port: Number(process.env.PORT) || 5000,
  host: process.env.HOST || '::',
  instanceId: process.env.INSTANCE_ID || process.env.RAILWAY_REPLICA_ID || require('node:os').hostname(),
  shutdownTimeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10_000,
  db: {
    get url () {
      return process.env.DATABASE_URL
    },
    ssl: process.env.DB_SSL === 'true',
    logging: process.env.DB_LOGGING === 'true'
  },
  mongo: {
    get url () {
      return process.env.MONGO_URI
    },
    retryMs: Number(process.env.MONGO_RETRY_MS) || 5000,
    timeoutMs: Number(process.env.MONGO_TIMEOUT_MS) || 3000
  },
  redis: {
    get url () {
      return process.env.REDIS_URL || ''
    },
    connectTimeoutMs: Number(process.env.REDIS_CONNECT_TIMEOUT_MS) || 3000,
    retryMaxMs: Number(process.env.REDIS_RETRY_MAX_MS) || 3000
  },
  chat: {
    reconcileIntervalMs: Number(process.env.CHAT_RECONCILE_INTERVAL_MS) || 10 * 60_000
  },
  clientUrl: (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim()),
  jwt: {
    get secret () {
      return process.env.JWT_SECRET
    },
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  },
  bcryptRounds: 10,
  qrLogin: {
    get ttlSec () {
      return Number(process.env.QR_LOGIN_TTL_SEC) || 60
    }
  },
  ticket: {
    get secret () {
      return process.env.TICKET_SECRET
    },
    checkInBeforeMinutes: 120
  },
  emailReminders: {
    intervalMs: Number(process.env.EMAIL_REMINDERS_INTERVAL_MS) || 30_000,
    retryMs: Number(process.env.EMAIL_REMINDERS_RETRY_MS) || 120_000,
    maxAttempts: Number(process.env.EMAIL_REMINDERS_MAX_ATTEMPTS) || 5,
    batch: Number(process.env.EMAIL_REMINDERS_BATCH) || 50,
    maxAgeMs: Number(process.env.EMAIL_REMINDERS_MAX_AGE_MS) || 24 * 3600e3
  },
  ai: {
    get baseUrl () { return (process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '') },
    get model () { return process.env.AI_MODEL || '' },
    get apiKey () { return process.env.AI_API_KEY || '' },
    get jsonMode () { return process.env.AI_JSON_MODE !== 'false' },
    timeoutMs: 4000,
    get ratePerMinute () { return Number(process.env.ASSISTANT_RATE_PER_MIN) || 10 },
    get ratePerDay () { return Number(process.env.ASSISTANT_RATE_PER_DAY) || 100 },
    cacheTtlSec: 600
  },
  reminders: {
    intervalMs: Number(process.env.REMINDER_INTERVAL_MS) || 30_000,
    defaultOffsetMinutes: 24 * 60
  },
  trustProxy: Number(process.env.TRUST_PROXY) || 1,
  rateLimit: {
    windowMs: 15 * 60 * 1000,
    apiMax: Number(process.env.API_RATE_LIMIT) || 300,
    authMax: Number(process.env.AUTH_RATE_LIMIT) || 20,
    authWindowMs: Number(process.env.AUTH_RATE_WINDOW_MS) || 15 * 60 * 1000,
    resetIpMax: Number(process.env.RESET_RATE_LIMIT_IP) || 10,
    resetEmailMax: Number(process.env.RESET_RATE_LIMIT_EMAIL) || 3
  },
  get appUrl () {
    return (process.env.APP_URL || config.clientUrl[0]).replace(/\/+$/, '')
  },
  passwordReset: {
    ttlMinutes: 30
  },
  mail: {
    get host () { return process.env.SMTP_HOST || '' },
    get port () { return Number(process.env.SMTP_PORT) || 1025 },
    get secure () { return process.env.SMTP_SECURE === 'true' },
    get user () { return process.env.SMTP_USER || '' },
    get pass () { return process.env.SMTP_PASS || '' },
    get from () { return process.env.MAIL_FROM || brand.mailFrom }
  }
}

module.exports = config

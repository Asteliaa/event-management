const rateLimit = require('express-rate-limit')
const { ipKeyGenerator } = rateLimit
const config = require('../config')
const redis = require('../db/redis')
const { FallbackStore } = require('./rateLimitStore')

// При заданном REDIS_URL счетчики лимитов общие для всех экземпляров (rate-limit-redis), иначе – в памяти.
// Соединение с Redis создается здесь же: модуль лимитов загружается раньше, чем стартует сервер
redis.start()
const store = (name) => new FallbackStore(`rl:${name}:`)

// Ограничение регистраций с одного IP
const authLimiter = rateLimit({
  store: store('auth'),
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.authMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => config.isTest && !process.env.TEST_RATE_LIMIT,
  handler: (req, res) => res.status(429).json({
    error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Слишком много попыток, повторите через 15 минут' }
  })
})

// Ограничение входа: считаются только неудачные попытки (успешный вход лимит не тратит), ключ – «IP + email».
// Email приводится к нижнему регистру и без пробелов по краям, поэтому «A@x.y» и « a@x.y » – одна пара.
// Подбор пароля к одному адресу блокируется, а другие адреса с того же IP (общая сеть, показ на защите) не страдают.
// Ответ при превышении прежний: 429 TOO_MANY_REQUESTS
const normalizeEmail = (req) => String(req.body?.email ?? '').trim().toLowerCase()
const loginLimiter = rateLimit({
  store: store('login'),
  windowMs: config.rateLimit.authWindowMs,
  limit: config.rateLimit.authMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${normalizeEmail(req)}`,
  skip: () => config.isTest && !process.env.TEST_RATE_LIMIT,
  handler: (req, res) => res.status(429).json({
    error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Слишком много попыток, повторите через 15 минут' }
  })
})

const tooMany = (message) => (req, res) => res.status(429).json({
  error: { status: 429, code: 'TOO_MANY_REQUESTS', message }
})
const skip = () => config.isTest && !process.env.TEST_RATE_LIMIT

// Восстановление пароля: запросы и попытки сброса с одного IP за 15 минут
const resetIpLimiter = rateLimit({
  store: store('reset-ip'),
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.resetIpMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip,
  handler: tooMany('Слишком много запросов восстановления, повторите через 15 минут')
})

// Письма на один адрес за час (ставится после проверки тела: email уже нормализован).
// Ответ одинаков для существующих и несуществующих адресов
const resetEmailLimiter = rateLimit({
  store: store('reset-email'),
  windowMs: 60 * 60 * 1000,
  limit: config.rateLimit.resetEmailMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip,
  keyGenerator: (req) => `email:${req.body.email}`,
  handler: tooMany('Письмо на этот адрес уже отправлялось несколько раз, повторите через час')
})

// Общий лимит всех запросов к /api/v1 с одного IP (защита от переполнения); строгие лимиты выше действуют дополнительно
const apiLimiter = rateLimit({
  store: store('api'),
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.apiMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip,
  handler: tooMany('Слишком много запросов, повторите позже')
})

// Помощник Грид: сообщений в минуту на IP и в сутки на пользователя (без входа – на IP)
const assistantMinuteLimiter = rateLimit({
  store: store('assistant-min'),
  windowMs: 60 * 1000,
  limit: () => config.ai.ratePerMinute,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip,
  handler: tooMany('Слишком много сообщений помощнику, повторите через минуту')
})
const assistantDayLimiter = rateLimit({
  store: store('assistant-day'),
  windowMs: 24 * 60 * 60 * 1000,
  limit: () => config.ai.ratePerDay,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip,
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip)}`),
  handler: tooMany('На сегодня лимит сообщений помощнику исчерпан, попробуйте завтра')
})

module.exports = { assistantMinuteLimiter, assistantDayLimiter, apiLimiter, authLimiter, loginLimiter, resetIpLimiter, resetEmailLimiter }

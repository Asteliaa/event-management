// Единая точка чтения переменных окружения: остальной код не обращается к process.env напрямую
require('dotenv').config()
const brand = require('./brand')

const env = process.env.NODE_ENV || 'development'

const config = {
  env,
  isTest: env === 'test',
  isProd: env === 'production',
  port: Number(process.env.PORT) || 5000,
  // адрес прослушивания: :: – все адреса IPv6 и IPv4 (приватная сеть Railway работает по IPv6);
  // если IPv6 в системе выключен, server.js переходит на 0.0.0.0
  host: process.env.HOST || '::',
  // имя экземпляра backend для заголовка X-Instance и /ready: INSTANCE_ID, на Railway – id реплики
  // (RAILWAY_REPLICA_ID), иначе имя хоста (в Docker это id контейнера)
  instanceId: process.env.INSTANCE_ID || process.env.RAILWAY_REPLICA_ID || require('node:os').hostname(),
  // сколько ждать корректного завершения по SIGTERM/SIGINT, прежде чем завершить процесс принудительно (мс)
  shutdownTimeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10_000,
  db: {
    // postgres://user:password@host:5432/database
    get url () {
      return process.env.DATABASE_URL
    },
    // DB_SSL=true – для управляемых облачных баз (Render, Supabase и т. п.)
    ssl: process.env.DB_SSL === 'true',
    logging: process.env.DB_LOGGING === 'true'
  },
  // MongoDB – только сообщения чата мероприятий. Остальные данные и права доступа – в PostgreSQL.
  // Без MONGO_URI или при недоступной MongoDB приложение работает, а чат сообщает, что временно недоступен
  mongo: {
    // mongodb://user:password@host:27017/eventhub_chat
    get url () {
      return process.env.MONGO_URI
    },
    // пауза между попытками подключения, если MongoDB недоступна при запуске
    retryMs: Number(process.env.MONGO_RETRY_MS) || 5000,
    // сколько ждать ответа сервера MongoDB, прежде чем считать его недоступным
    timeoutMs: Number(process.env.MONGO_TIMEOUT_MS) || 3000
  },
  // Redis – только для нескольких экземпляров backend: адаптер Socket.IO и общие лимиты запросов.
  // Без REDIS_URL приложение работает как один экземпляр (события и лимиты – в памяти процесса)
  redis: {
    // redis://[:password@]host:6379[/db]
    get url () {
      return process.env.REDIS_URL || ''
    },
    connectTimeoutMs: Number(process.env.REDIS_CONNECT_TIMEOUT_MS) || 3000,
    // наибольшая пауза между попытками переподключения
    retryMaxMs: Number(process.env.REDIS_RETRY_MAX_MS) || 3000
  },
  chat: {
    // как часто сверять сообщения чата в MongoDB с PostgreSQL (удаленные аккаунты и мероприятия)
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
  // Вход по QR-коду (только с Redis): время жизни одноразовой сессии, секунды
  qrLogin: {
    get ttlSec () {
      return Number(process.env.QR_LOGIN_TTL_SEC) || 60
    }
  },
  // QR-билеты: секрет подписи HMAC-SHA256 (отдельный от JWT_SECRET) и окно чек-ина
  ticket: {
    get secret () {
      return process.env.TICKET_SECRET
    },
    // отметка прихода открывается за checkInBeforeMinutes до начала и закрывается с окончанием мероприятия
    checkInBeforeMinutes: 120
  },
  // Письма-напоминания (docs/email-reminders.md): отдельный проход планировщика с простым интервалом между попытками
  emailReminders: {
    intervalMs: Number(process.env.EMAIL_REMINDERS_INTERVAL_MS) || 30_000,
    retryMs: Number(process.env.EMAIL_REMINDERS_RETRY_MS) || 120_000,
    maxAttempts: Number(process.env.EMAIL_REMINDERS_MAX_ATTEMPTS) || 5,
    batch: Number(process.env.EMAIL_REMINDERS_BATCH) || 50,
    // старше этого возраста уведомление письмом уже не рассылается
    maxAgeMs: Number(process.env.EMAIL_REMINDERS_MAX_AGE_MS) || 24 * 3600e3
  },
  // Помощник Грид (docs/assistant.md): любой OpenAI-совместимый провайдер. Без AI_API_KEY работает режим правил.
  // Название модели в коде не зашито: задается только переменной AI_MODEL
  ai: {
    get baseUrl () { return (process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '') },
    get model () { return process.env.AI_MODEL || '' },
    get apiKey () { return process.env.AI_API_KEY || '' },
    get jsonMode () { return process.env.AI_JSON_MODE !== 'false' },
    // время ожидания ответа модели на один вызов, мс
    timeoutMs: 4000,
    // лимиты сообщений помощнику: в минуту на IP и в сутки на пользователя (без входа – на IP)
    get ratePerMinute () { return Number(process.env.ASSISTANT_RATE_PER_MIN) || 10 },
    get ratePerDay () { return Number(process.env.ASSISTANT_RATE_PER_DAY) || 100 },
    cacheTtlSec: 600
  },
  reminders: {
    // как часто планировщик проверяет наступившие напоминания
    intervalMs: Number(process.env.REMINDER_INTERVAL_MS) || 30_000,
    // автоматическое напоминание при регистрации: за сутки до начала
    defaultOffsetMinutes: 24 * 60
  },
  // число доверенных прокси перед backend (X-Forwarded-For): 1 – nginx в Compose; на Railway – 2 (граница сети Railway и nginx)
  trustProxy: Number(process.env.TRUST_PROXY) || 1,
  rateLimit: {
    windowMs: 15 * 60 * 1000,
    // общий лимит запросов к /api/v1 с одного IP за окно windowMs (строгие лимиты входа и регистрации – отдельно)
    apiMax: Number(process.env.API_RATE_LIMIT) || 300,
    authMax: Number(process.env.AUTH_RATE_LIMIT) || 20,
    // окно лимита входа (мс); отдельная настройка нужна тестам, по умолчанию 15 минут
    authWindowMs: Number(process.env.AUTH_RATE_WINDOW_MS) || 15 * 60 * 1000,
    // восстановление пароля: запросы с одного IP за 15 минут и письма на один адрес за час
    resetIpMax: Number(process.env.RESET_RATE_LIMIT_IP) || 10,
    resetEmailMax: Number(process.env.RESET_RATE_LIMIT_EMAIL) || 3
  },
  // Доверенный адрес клиента для ссылок в письмах: берется из конфигурации, а не из заголовка Host запроса
  get appUrl () {
    return (process.env.APP_URL || config.clientUrl[0]).replace(/\/+$/, '')
  },
  passwordReset: {
    ttlMinutes: 30
  },
  // SMTP для писем (восстановление пароля). В разработке – Mailpit (SMTP_HOST=127.0.0.1, SMTP_PORT=1025);
  // без SMTP_HOST письма не отправляются (в журнал пишется только факт сбоя, без адреса и ссылки)
  mail: {
    get host () { return process.env.SMTP_HOST || '' },
    get port () { return Number(process.env.SMTP_PORT) || 1025 },
    // true – SMTPS (обычно порт 465); иначе STARTTLS, если сервер его предлагает
    get secure () { return process.env.SMTP_SECURE === 'true' },
    get user () { return process.env.SMTP_USER || '' },
    get pass () { return process.env.SMTP_PASS || '' },
    get from () { return process.env.MAIL_FROM || brand.mailFrom }
  }
}

module.exports = config

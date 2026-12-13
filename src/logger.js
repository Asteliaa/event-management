// Единый логгер без зависимостей. Уровни: debug, info, warn, error.
// production: одна строка JSON на запись (удобно для журналов Railway), иначе читаемый текст.
// В каждой записи есть instanceId (id реплики Railway или имя хоста). В тестах вывод отключён.
// Это единственный модуль, где разрешён console (правило no-console).
const os = require('node:os')

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }

const defaultInstanceId = () => process.env.INSTANCE_ID || process.env.RAILWAY_REPLICA_ID || os.hostname()

// Ошибка в поле записи превращается в простой объект (иначе JSON.stringify даст {})
const normalize = (value) => {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, code: value.code, stack: value.stack }
  }
  return value
}

const prepareFields = (fields) => {
  if (fields === undefined || fields === null) return {}
  if (fields instanceof Error) return { err: normalize(fields) }
  if (typeof fields !== 'object') return { value: fields }
  const out = {}
  for (const [key, value] of Object.entries(fields)) out[key] = normalize(value)
  return out
}

const createLogger = ({
  env = process.env.NODE_ENV || 'development',
  level = process.env.LOG_LEVEL,
  instanceId = defaultInstanceId(),
  write = (lvl, line) => {
    if (lvl === 'error') console.error(line)
    else if (lvl === 'warn') console.warn(line)
    else console.log(line)
  },
  now = () => new Date()
} = {}) => {
  const silent = env === 'test' && !level
  const threshold = LEVELS[level] || (env === 'production' ? LEVELS.info : LEVELS.debug)
  const json = env === 'production'

  const emit = (lvl, message, fields) => {
    if (silent || LEVELS[lvl] < threshold) return
    const extra = prepareFields(fields)
    if (json) {
      write(lvl, JSON.stringify({ time: now().toISOString(), level: lvl, instanceId, msg: String(message), ...extra }))
      return
    }
    const { err, ...rest } = extra
    const tail = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : ''
    const stack = err ? `\n${err.stack || err.message}` : ''
    write(lvl, `${now().toISOString()} ${lvl.toUpperCase().padEnd(5)} [${instanceId}] ${message}${tail}${stack}`)
  }

  return {
    debug: (message, fields) => emit('debug', message, fields),
    info: (message, fields) => emit('info', message, fields),
    warn: (message, fields) => emit('warn', message, fields),
    error: (message, fields) => emit('error', message, fields)
  }
}

module.exports = createLogger()
module.exports.createLogger = createLogger

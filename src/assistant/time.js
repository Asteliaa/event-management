// Дата и время в поясе пользователя (IANA) средствами Intl: без внешних библиотек.
// Нужны правилам разбора («на выходных»), подстановке даты в промпт и фильтру по времени суток.
const DEFAULT_TZ = 'Europe/Warsaw'
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAYS_RU = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']

const formatters = new Map()
const formatter = (tz) => {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }))
  }
  return formatters.get(tz)
}

// Компоненты момента времени в поясе tz; weekday: 0 – воскресенье … 6 – суббота
const parts = (date, tz) => {
  const o = {}
  for (const p of formatter(tz).formatToParts(date)) o[p.type] = p.value
  return {
    year: Number(o.year),
    month: Number(o.month),
    day: Number(o.day),
    hour: Number(o.hour) % 24,
    minute: Number(o.minute),
    second: Number(o.second),
    weekday: WEEKDAYS_EN.indexOf(o.weekday)
  }
}

const offsetMs = (date, tz) => {
  const p = parts(date, tz)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000
}

// Местное время в поясе tz → момент времени (день может выходить за границы месяца: 32-е число и т. п.)
const zonedToUtc = ({ year, month, day, hour = 0, minute = 0, second = 0, ms = 0 }, tz) => {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  const first = guess - offsetMs(new Date(guess), tz)
  return new Date(guess - offsetMs(new Date(first), tz))
}

const startOfDay = (date, tz, addDays = 0) => {
  const p = parts(date, tz)
  return zonedToUtc({ year: p.year, month: p.month, day: p.day + addDays }, tz)
}
const endOfDay = (date, tz, addDays = 0) => new Date(startOfDay(date, tz, addDays + 1).getTime() - 1)

const pad = (n) => String(n).padStart(2, '0')
const isoDate = (date, tz) => {
  const p = parts(date, tz)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}
const hhmm = (date, tz) => {
  const p = parts(date, tz)
  return `${pad(p.hour)}:${pad(p.minute)}`
}
const weekdayRu = (date, tz) => WEEKDAYS_RU[parts(date, tz).weekday]

// «2026-12-12T00:00:00+01:00»: смещение пояса на момент date
const isoWithOffset = (date, tz) => {
  const p = parts(date, tz)
  const off = Math.round(offsetMs(date, tz) / 60000)
  const sign = off < 0 ? '-' : '+'
  const abs = Math.abs(off)
  return `${isoDate(date, tz)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/i

// Строка ISO 8601 → момент времени. Без смещения время считается местным в поясе tz. Некорректная строка → null
const parseIso = (value, tz) => {
  if (typeof value !== 'string') return null
  const m = ISO_RE.exec(value.trim())
  if (!m) return null
  const [, y, mo, d, h = '0', mi = '0', s = '0', off] = m
  const [year, month, day, hour, minute, second] = [y, mo, d, h, mi, s].map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null
  let date
  if (off) {
    date = new Date(`${y}-${mo}-${d}T${pad(hour)}:${pad(minute)}:${pad(second)}${off.toUpperCase() === 'Z' ? 'Z' : off.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`)
  } else {
    date = zonedToUtc({ year, month, day, hour, minute, second }, tz)
  }
  return Number.isNaN(date.getTime()) ? null : date
}

module.exports = {
  DEFAULT_TZ, parts, zonedToUtc, startOfDay, endOfDay, isoDate, hhmm, weekdayRu, isoWithOffset, parseIso
}

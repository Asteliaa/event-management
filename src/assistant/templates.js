// Шаблоны ответов запасного режима и очистка текста модели
const time = require('./time')

const OFFTOPIC_REPLY = 'Я помогаю выбрать мероприятие на MeetGrid. Расскажите, что вам интересно: тема, формат, город или время'
const EMPTY_REPLY = 'Ничего не нашлось. Попробуйте другую тему или даты'
const REPLY_LIMIT = 300

const plural = (n, one, few, many) => {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const FORMAT_RU = { online: 'онлайн', offline: 'очно', hybrid: 'гибрид' }
const dayText = (iso, tz) => {
  const p = time.parts(new Date(iso), tz)
  return `${p.day} ${MONTHS_GEN[p.month - 1]}`
}

// «онлайн, IT и разработка, Минск, 12–13 декабря, после 17:00»
const describeFilters = (filters, { categories, tz }) => {
  const parts = []
  if (filters.format) parts.push(FORMAT_RU[filters.format])
  if (filters.categoryId) {
    const c = categories.find((x) => String(x.id) === String(filters.categoryId))
    if (c) parts.push(c.name)
  }
  if (filters.q) parts.push(`«${filters.q}»`)
  if (filters.city) parts.push(filters.city)
  if (filters.dateFrom || filters.dateTo) {
    const a = filters.dateFrom && dayText(filters.dateFrom, tz)
    const b = filters.dateTo && dayText(filters.dateTo, tz)
    parts.push(a && b && a !== b ? `${a} – ${b}` : a || b)
  }
  if (filters.timeFrom && filters.timeTo) parts.push(`с ${filters.timeFrom} до ${filters.timeTo}`)
  else if (filters.timeFrom) parts.push(`после ${filters.timeFrom}`)
  if (filters.hasFreeSeats) parts.push('со свободными местами')
  return parts.join(', ')
}

const RELAXED_RU = {
  timeFrom: 'это время',
  dates: 'эти даты',
  city: 'этот город',
  format: 'этот формат',
  hasFreeSeats: 'свободные места'
}

// Ответ по шаблону: found – число найденных мероприятий
const templateReply = ({ found, shown, filters, relaxed, categories, tz }) => {
  if (!found) return EMPTY_REPLY
  if (relaxed.length) {
    const what = relaxed.map((r) => RELAXED_RU[r]).join(' и ')
    return `На ${what} ничего нет, вот ближайшие варианты`
  }
  const description = describeFilters(filters, { categories, tz })
  const noun = plural(found, 'мероприятие', 'мероприятия', 'мероприятий')
  const base = description ? `Нашлось ${found} ${noun} по фильтрам: ${description}` : `Нашлось ${found} ${noun}, вот ближайшие`
  const text = found > shown ? `${base}. Показываю ${shown}` : base
  return text.slice(0, REPLY_LIMIT)
}

// Текст модели → простой текст: без тегов, markdown, ссылок и лишних пробелов, до 300 символов
const cleanText = (text, limit = REPLY_LIMIT) => {
  let s = String(text ?? '')
  s = s.replace(/<[^>]*>/g, ' ')
  s = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
  s = s.replace(/[*_`#>~|]+/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s.length > limit ? s.slice(0, limit).trim() : s
}

module.exports = { OFFTOPIC_REPLY, EMPTY_REPLY, REPLY_LIMIT, templateReply, describeFilters, cleanText }

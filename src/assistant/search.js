// Поиск мероприятий для помощника: та же функция сервиса, что и у GET /events (только опубликованные и будущие).
// Фильтры, которых нет в каталоге (формат hybrid/offline, время суток, свободные места), применяются после выборки.
const eventService = require('../services/event.service')
const time = require('./time')

const CANDIDATES = 10
const FETCH_LIMIT = 100

// Формат по данным мероприятия: онлайн без адреса, очное или гибрид (есть и онлайн-доступ, и место)
const eventFormat = (event) => {
  const loc = event.location || {}
  const place = Boolean(loc.city || loc.venue)
  if (loc.online) return place ? 'hybrid' : 'online'
  return 'offline'
}

// Начало слова для поиска подстрокой: «программирование» найдет и «программирования»
const stem = (word) => {
  const w = word.toLowerCase()
  if (w.length >= 7) return w.slice(0, -2)
  if (w.length >= 5) return w.slice(0, -1)
  return w
}

const fetchFor = (filters, keyword) => {
  const query = { page: 1, limit: FETCH_LIMIT, when: 'upcoming', sort: 'date' }
  if (keyword) query.search = stem(keyword)
  if (filters.categoryId) query.category = String(filters.categoryId)
  if (filters.city) query.city = filters.city
  if (filters.dateFrom) query.from = new Date(filters.dateFrom)
  if (filters.dateTo) query.to = new Date(filters.dateTo)
  if (filters.format === 'online' || filters.format === 'hybrid') query.online = true
  if (filters.format === 'offline') query.online = false
  return eventService.list(query)
}

const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

// Мероприятия по фильтрам: до CANDIDATES штук, ближайшие первыми (при нескольких ключевых словах – сначала подошедшие по большему числу слов)
const find = async (filters, { tz }) => {
  const keywords = filters.q ? filters.q.split(/\s+/).filter(Boolean).slice(0, 3) : []
  const pages = await Promise.all((keywords.length ? keywords : [null]).map((k) => fetchFor(filters, k)))
  const byId = new Map()
  for (const page of pages) {
    for (const event of page.data) {
      const entry = byId.get(String(event.id)) || { event, score: 0 }
      entry.score += 1
      byId.set(String(event.id), entry)
    }
  }
  let entries = [...byId.values()]
  if (filters.format === 'online' || filters.format === 'offline' || filters.format === 'hybrid') {
    entries = entries.filter(({ event }) => eventFormat(event) === filters.format)
  }
  if (filters.timeFrom || filters.timeTo) {
    entries = entries.filter(({ event }) => {
      const at = minutesOf(time.hhmm(event.startsAt, tz))
      return (!filters.timeFrom || at >= minutesOf(filters.timeFrom)) && (!filters.timeTo || at < minutesOf(filters.timeTo))
    })
  }
  if (filters.hasFreeSeats) entries = entries.filter(({ event }) => event.seatsLeft === null || event.seatsLeft > 0)
  entries.sort((a, b) => b.score - a.score || a.event.startsAt - b.event.startsAt || Number(a.event.id) - Number(b.event.id))
  return entries.slice(0, CANDIDATES).map((e) => e.event)
}

// Порядок ослабления: время суток → даты → город → формат и места (остаются только q и категория)
const RELAX_STEPS = [
  { name: 'timeFrom', drop: ['timeFrom', 'timeTo'] },
  { name: 'dates', drop: ['dateFrom', 'dateTo'] },
  { name: 'city', drop: ['city'] },
  { name: 'format', drop: ['format'] },
  { name: 'hasFreeSeats', drop: ['hasFreeSeats'] }
]

// { events, filters (примененные), relaxed: [имена ослабленных фильтров] }
const findWithRelax = async (filters, ctx) => {
  let current = { ...filters }
  let events = await find(current, ctx)
  const relaxed = []
  for (const step of RELAX_STEPS) {
    if (events.length) break
    if (!step.drop.some((key) => current[key] !== undefined)) continue
    current = Object.fromEntries(Object.entries(current).filter(([key]) => !step.drop.includes(key)))
    relaxed.push(step.name)
    events = await find(current, ctx)
  }
  return { events, filters: events.length || !relaxed.length ? current : filters, relaxed: events.length ? relaxed : [] }
}

module.exports = { find, findWithRelax, eventFormat, CANDIDATES }

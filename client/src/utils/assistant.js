// Помощник Грид: чистые функции клиента (история для сервера, ссылка в каталог, подписи карточек)
import { browserTimeZone, formatEventMoment, placeOf, seatsLeftText } from './format.js'

export const MAX_TEXT = 300
export const MAX_HISTORY = 6

export const GREETING = 'Привет, я Грид. Расскажите, что ищете: тему, формат, город или время. Можно просто написать «не знаю, куда сходить»'
export const SUGGESTIONS = ['Что есть на выходных', 'Онлайн по IT', 'Где есть свободные места']
export const NETWORK_ERROR = 'Не получилось связаться, попробуйте еще раз'
export const LIMIT_ERROR = 'Я немного устал, попробуйте через минуту'
export const LLM_NOTE = 'Ответы готовит языковая модель. Личные данные ей не передаются'

// Последние сообщения для сервера: только роль и текст; приветствие и ошибки не отправляются
export function toRequestMessages (messages) {
  return messages
    .filter((m) => !m.local && !m.error && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({ role: m.role, text: m.text.trim().slice(0, MAX_TEXT) }))
    .slice(-MAX_HISTORY)
}

// Тело запроса: сообщения и пояс пользователя
export const buildRequest = (messages) => ({ messages: toRequestMessages(messages), tz: browserTimeZone() })

// «0», «1-3» для события аналитики: количество, без самих мероприятий
export const resultsBucket = (count) => (count > 0 ? '1-3' : '0')

const isoDay = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value)) ? String(value).slice(0, 10) : '')
const nextDay = (day) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

// Фильтры помощника → параметры каталога /events (search, category, city, online, from, to)
export function catalogUrl (filters = {}) {
  const params = new URLSearchParams()
  if (filters.q) params.set('search', String(filters.q))
  if (filters.categoryId) params.set('category', String(filters.categoryId))
  if (filters.city) params.set('city', String(filters.city))
  if (filters.format === 'online') params.set('online', 'true')
  if (filters.format === 'offline') params.set('online', 'false')
  const from = isoDay(filters.dateFrom)
  const to = isoDay(filters.dateTo)
  if (from) params.set('from', from)
  // в каталоге «до» – начало суток, поэтому берется следующий день
  if (to) params.set('to', nextDay(to))
  const query = params.toString()
  return query ? `/events?${query}` : '/events'
}

// Формат мероприятия для карточки чата
export function formatLabel (event) {
  const loc = event.location || {}
  const place = Boolean(loc.city || loc.venue)
  if (loc.online) return place ? 'Гибрид' : 'Онлайн'
  return 'Очно'
}

// Подписи компактной карточки: дата и время, формат и место, свободные места
export function cardInfo (event) {
  const when = event.startsAt ? formatEventMoment(event.startsAt, event.timezone, { date: 'short' }) : 'Дата не задана'
  const loc = event.location || {}
  const place = loc.online && !(loc.city || loc.venue) ? '' : placeOf({ ...event, location: { ...loc, online: false } })
  const where = [formatLabel(event), place].filter(Boolean).join(', ')
  const seats = event.capacity > 0 && typeof event.seatsLeft === 'number' ? seatsLeftText(event.seatsLeft) : ''
  return { when, where, seats }
}

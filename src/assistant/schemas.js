const { z } = require('zod')
const { Event } = require('../models')
const { parseIso, endOfDay } = require('./time')

const MAX_MESSAGES = 6
const MAX_TEXT = 300
const FORMATS = ['online', 'offline', 'hybrid']

// Тело запроса POST /assistant/chat. Последнее сообщение – от пользователя
const chatRequest = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    text: z.string().trim().min(1, 'Сообщение не может быть пустым').max(MAX_TEXT, `Сообщение не длиннее ${MAX_TEXT} символов`)
  })).min(1, 'Нужно хотя бы одно сообщение').max(MAX_MESSAGES, `Не больше ${MAX_MESSAGES} последних сообщений`),
  tz: z.string().trim().refine(Event.isValidTimeZone, 'Неизвестный часовой пояс (нужен IANA, например Europe/Warsaw)').optional()
}).superRefine((value, ctx) => {
  if (value.messages.at(-1)?.role !== 'user') {
    ctx.addIssue({ code: 'custom', path: ['messages'], message: 'Последнее сообщение должно быть от пользователя' })
  }
})

// Поле, которое не прошло проверку, молча отбрасывается (null, неверный тип и т. п.), остальные сохраняются
const lenient = (schema) => schema.optional().catch(undefined)
const hhmm = z.string().trim().regex(/^([01]?\d|2[0-3]):[0-5]\d$/)

// Белый список фильтров. Лишние поля Zod отбрасывает сам (strip)
const rawFilters = z.object({
  q: lenient(z.string()),
  categoryId: lenient(z.union([z.number(), z.string()])),
  format: lenient(z.enum(FORMATS)),
  city: lenient(z.string()),
  dateFrom: lenient(z.string()),
  dateTo: lenient(z.string()),
  timeFrom: lenient(hhmm),
  // timeTo выставляют только правила («утром»); промпт модели его не упоминает
  timeTo: lenient(hhmm),
  hasFreeSeats: lenient(z.boolean())
})

// Шаг 1: ответ модели. Для search filters может отсутствовать
const understanding = z.discriminatedUnion('action', [
  z.object({ action: z.literal('search'), filters: rawFilters.catch({}).default({}) }),
  z.object({
    action: z.literal('clarify'),
    question: z.string().trim().min(1).max(MAX_TEXT),
    options: z.array(z.string().trim().min(1).max(60)).min(2).max(4)
  }),
  z.object({ action: z.literal('offtopic') })
])

// Шаг 2: ответ модели
const replyOutput = z.object({
  reply: z.string(),
  eventIds: z.array(z.union([z.number(), z.string()])).catch([])
})

const pad = (s) => (s.length === 4 ? `0${s}` : s)

// Сырые фильтры → проверенные по справочникам. Неизвестные категория и город отбрасываются.
// ctx: { categories: [{id, name}], cities: [string], tz }
const sanitizeFilters = (raw, ctx) => {
  const f = rawFilters.parse(raw || {})
  const out = {}

  if (f.q) {
    const words = f.q.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#]*/gu) || []
    const q = words.map((w) => w.slice(0, 30)).slice(0, 3).join(' ')
    if (q) out.q = q
  }
  if (f.categoryId !== undefined) {
    const id = String(f.categoryId).trim()
    if (ctx.categories.some((c) => String(c.id) === id)) out.categoryId = id
  }
  if (f.format) out.format = f.format
  if (f.city) {
    const city = ctx.cities.find((c) => c.toLowerCase() === f.city.trim().toLowerCase())
    if (city) out.city = city
  }
  // дата без времени: dateFrom – начало дня, dateTo – конец дня (в поясе пользователя)
  const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
  const bound = (value, end) => {
    const date = parseIso(value, ctx.tz)
    return date && end && DATE_ONLY.test(value.trim()) ? endOfDay(date, ctx.tz) : date
  }
  let [rawFrom, rawTo] = [f.dateFrom, f.dateTo]
  const a = rawFrom && parseIso(rawFrom, ctx.tz)
  const b = rawTo && parseIso(rawTo, ctx.tz)
  if (a && b && a > b) [rawFrom, rawTo] = [rawTo, rawFrom]
  const from = rawFrom ? bound(rawFrom, false) : null
  const to = rawTo ? bound(rawTo, true) : null
  if (from) out.dateFrom = from.toISOString()
  if (to) out.dateTo = to.toISOString()
  if (f.timeFrom) out.timeFrom = pad(f.timeFrom)
  if (f.timeTo) out.timeTo = pad(f.timeTo)
  if (f.hasFreeSeats === true) out.hasFreeSeats = true
  return out
}

module.exports = { chatRequest, understanding, replyOutput, sanitizeFilters, MAX_MESSAGES, MAX_TEXT, FORMATS }

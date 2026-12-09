// Помощник Грид: два шага модели и запасной режим правил (docs/assistant.md).
// Шаг 1 – понять запрос (фильтры, уточнение или «не по теме»); поиск выполняет сервис мероприятий;
// шаг 2 – короткий ответ по найденным. Модель не добавляет мероприятий: карточки строятся только по данным БД.
// Диалоги на сервере не хранятся; в журнал не попадает текст сообщений.
const categoryService = require('../services/category.service')
const eventService = require('../services/event.service')
const logger = require('../logger')
const llmClient = require('./llmClient')
const rules = require('./rules')
const search = require('./search')
const cache = require('./cache')
const time = require('./time')
const { understanding, replyOutput, sanitizeFilters } = require('./schemas')
const { UNDERSTAND_PROMPT, REPLY_PROMPT, LEAK_MARKERS, render } = require('./prompts')
const { OFFTOPIC_REPLY, templateReply, cleanText } = require('./templates')

const SHOWN = 3

const loadReferences = async () => {
  const [categories, cities] = await Promise.all([
    categoryService.list(),
    eventService.cities()
  ])
  return { categories: categories.map((c) => ({ id: String(c.id), name: c.name, eventsCount: c.eventsCount })), cities }
}

// Данные диалога в тег <user_messages>: нумерация и роль; угловые скобки убираются, чтобы текст не закрыл тег
const dialogue = (messages) => messages
  .map((m, i) => `[${i + 1} ${m.role}] ${m.text.replace(/[<>]/g, ' ')}`).join('\n')

const promptValues = ({ now, tz, categories, cities }) => {
  const p = time.parts(now, tz)
  const toSat = p.weekday === 0 ? 0 : (6 - p.weekday + 7) % 7
  const sat = time.startOfDay(now, tz, p.weekday === 0 ? 0 : toSat)
  const sun = time.endOfDay(now, tz, (p.weekday === 0 ? 0 : toSat) + (p.weekday === 0 ? 0 : 1))
  const it = categories.find((c) => /\bit\b|технолог|разработ|програм/i.test(c.name)) || categories[0]
  return {
    today: time.isoDate(now, tz),
    weekday: time.weekdayRu(now, tz),
    tz,
    categories: categories.map((c) => `${c.id}: ${c.name}`).join('; ') || 'нет',
    cities: cities.join(', ') || 'нет',
    exampleCategoryId: it ? it.id : 1,
    weekendFrom: time.isoWithOffset(sat, tz),
    weekendTo: time.isoWithOffset(sun, tz)
  }
}

const logFallback = (err) => {
  // только короткая причина: без текста сообщений, ключа и тел ответов провайдера
  logger.warn('Помощник: запасной режим', { reason: err?.reason || 'invalid_output' })
}

const understandWithLlm = async (llm, messages, ctx) => {
  const text = await llm.complete({
    system: render(UNDERSTAND_PROMPT, promptValues(ctx)),
    user: `<user_messages>\n${dialogue(messages)}\n</user_messages>`,
    temperature: 0,
    maxTokens: 300
  })
  const json = llmClient.extractJson(text)
  const parsed = understanding.safeParse(json)
  if (!parsed.success) throw new Error('invalid')
  const result = parsed.data
  if (result.action === 'search') return { action: 'search', filters: sanitizeFilters(result.filters, ctx) }
  if (result.action === 'offtopic') return { action: 'offtopic' }
  const question = cleanText(result.question)
  const options = [...new Set(result.options.map((o) => cleanText(o, 60)).filter(Boolean))]
  if (!question || options.length < 2) throw new Error('invalid')
  return { action: 'clarify', question, options }
}

const eventForModel = (event, tz) => ({
  id: Number(event.id),
  title: String(event.title).replace(/[<>]/g, ' ').slice(0, 150),
  startsAt: `${time.isoDate(new Date(event.startsAt), tz)} ${time.hhmm(new Date(event.startsAt), tz)}`,
  format: search.eventFormat(event),
  city: event.location?.city || null,
  freeSeats: event.seatsLeft === undefined ? null : event.seatsLeft
})

// Шаг 2: короткий ответ и выбор мероприятий. Любой сбой → null (используется шаблон)
const replyWithLlm = async (llm, { userMessage, filters, relaxed, events, ctx }) => {
  const user = [
    `<user_message>${userMessage.replace(/[<>]/g, ' ')}</user_message>`,
    `<filters>${JSON.stringify(filters)}</filters>`,
    `<relaxed>${JSON.stringify(relaxed)}</relaxed>`,
    `<events>${JSON.stringify(events.map((e) => eventForModel(e, ctx.tz)))}</events>`
  ].join('\n')
  try {
    const text = await llm.complete({ system: REPLY_PROMPT, user, temperature: 0.4, maxTokens: 250 })
    const parsed = replyOutput.safeParse(llmClient.extractJson(text))
    if (!parsed.success) return null
    const known = new Set(events.map((e) => String(e.id)))
    const ids = [...new Set(parsed.data.eventIds.map(String))].filter((id) => known.has(id)).slice(0, SHOWN)
    let reply = cleanText(parsed.data.reply)
    if (LEAK_MARKERS.some((m) => reply.toLowerCase().includes(m.toLowerCase()))) reply = ''
    return { reply, ids }
  } catch (err) {
    logFallback(err)
    return null
  }
}

const createService = ({ llm = llmClient, now = () => new Date() } = {}) => {
  const chat = async ({ messages, tz }) => {
    const started = Date.now()
    const zone = tz || time.DEFAULT_TZ
    const refs = await loadReferences()
    const ctx = { now: now(), tz: zone, ...refs }
    const useLlm = llm.isConfigured()

    const key = cache.keyFor([
      useLlm,
      zone,
      time.isoDate(ctx.now, zone),
      messages.map((m) => [m.role, m.text.toLowerCase().replace(/\s+/g, ' ').trim()])
    ])
    const cached = await cache.get(key)
    if (cached) return cached

    let source = 'rules'
    let understood = null
    let degraded = false
    if (useLlm) {
      try {
        understood = await understandWithLlm(llm, messages, ctx)
        source = 'llm'
      } catch (err) {
        degraded = true
        logFallback(err)
      }
    }
    if (!understood) understood = rules.understand(messages, ctx)

    let response
    if (understood.action === 'clarify') {
      response = { action: 'clarify', reply: understood.question, options: understood.options, source }
    } else if (understood.action === 'offtopic') {
      response = { action: 'offtopic', reply: OFFTOPIC_REPLY, source }
    } else {
      const found = await search.findWithRelax(understood.filters, ctx)
      let shown = found.events.slice(0, SHOWN)
      let reply = null
      if (source === 'llm' && found.events.length) {
        const out = await replyWithLlm(llm, {
          userMessage: messages.at(-1).text,
          filters: found.filters,
          relaxed: found.relaxed,
          events: found.events,
          ctx
        })
        if (out) {
          reply = out.reply || null
          if (out.ids.length) {
            const byId = new Map(found.events.map((e) => [String(e.id), e]))
            shown = out.ids.map((id) => byId.get(id))
          }
        }
      }
      if (!reply) {
        reply = templateReply({
          found: found.events.length,
          shown: shown.length,
          filters: found.filters,
          relaxed: found.relaxed,
          categories: ctx.categories,
          tz: zone
        })
      }
      response = {
        action: 'search',
        reply,
        events: shown.map((e) => e.toJSON()),
        filters: found.filters,
        ...(found.relaxed.length && { relaxed: found.relaxed }),
        source
      }
    }

    // ответ, полученный из-за сбоя модели, не кешируется: через минуту модель может отвечать
    if (!degraded) await cache.set(key, response)
    logger.info('Помощник: ответ', {
      source, action: response.action, results: response.events ? response.events.length : 0, ms: Date.now() - started
    })
    return response
  }

  return { chat }
}

module.exports = { createService, understandWithLlm, ...createService() }

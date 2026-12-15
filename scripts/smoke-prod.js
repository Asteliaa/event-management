#!/usr/bin/env node
// Проверка развернутого сайта: npm run smoke:prod -- https://адрес
// Только чтение: выполняются одни GET-запросы, ничего не создаётся и не изменяется, пароли и ключи не нужны.
// Код выхода 0 – все обязательные проверки пройдены, 1 – есть провал. Предупреждения (WARN) на код не влияют.
const raw = process.argv[2] || process.env.SMOKE_BASE_URL
if (!raw || raw.startsWith('-')) {
  console.error('Использование: npm run smoke:prod -- https://адрес-сайта')
  process.exit(2)
}
const BASE = raw.replace(/\/+$/, '')
const API = `${BASE}/api/v1`
const TIMEOUT_MS = 15_000

const results = []
const record = (level, name, detail = '') => {
  results.push(level)
  console.log(`${level.padEnd(4)} ${name}${detail ? ` – ${detail}` : ''}`)
}
const pass = (name, detail) => record('OK', name, detail)
const fail = (name, detail) => record('FAIL', name, detail)
const warn = (name, detail) => record('WARN', name, detail)

async function get (url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'manual' })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* не JSON */ }
  return { res, text, json, body: json?.data ?? json }
}

async function check (name, fn) {
  try {
    await fn()
  } catch (err) {
    fail(name, err.name === 'TimeoutError' ? `нет ответа за ${TIMEOUT_MS / 1000} с` : err.message)
  }
}

;(async () => {
  console.log(`Проверка ${BASE} (только GET), ${new Date().toISOString()}`)

  await check('Главная страница', async () => {
    const { res, text } = await get(`${BASE}/`)
    if (res.status !== 200) return fail('Главная страница', `HTTP ${res.status}`)
    if (!/MeetGrid/.test(text)) return fail('Главная страница', 'в HTML нет названия MeetGrid')
    pass('Главная страница', 'HTTP 200, название MeetGrid')
    const csp = res.headers.get('content-security-policy')
    csp ? pass('Заголовок CSP') : fail('Заголовок CSP', 'не отдаётся')
    res.headers.get('x-content-type-options') === 'nosniff' ? pass('X-Content-Type-Options: nosniff') : fail('X-Content-Type-Options', 'нет nosniff')
    if (BASE.startsWith('https://')) {
      const hsts = res.headers.get('strict-transport-security')
      hsts ? pass('HSTS') : warn('HSTS', 'заголовок не отдаётся')
    }
  })

  await check('Страница входа (SPA)', async () => {
    const { res, text } = await get(`${BASE}/login`)
    res.status === 200 && /<div id="root"/.test(text) ? pass('Страница входа (SPA)', 'HTTP 200') : fail('Страница входа (SPA)', `HTTP ${res.status}`)
  })

  await check('/api/v1/health', async () => {
    const { res, body } = await get(`${API}/health`)
    res.status === 200 && body?.status === 'ok' ? pass('/api/v1/health', 'status ok') : fail('/api/v1/health', `HTTP ${res.status}`)
  })

  await check('/api/v1/ready', async () => {
    const { res, body } = await get(`${API}/ready`)
    if (!body) return fail('/api/v1/ready', `HTTP ${res.status}, ответ не JSON`)
    const parts = ['db', 'mongo', 'redis'].map((k) => `${k} ${body[k] ?? '?'}`).join(', ')
    if (body.db !== 'up') return fail('/api/v1/ready', `PostgreSQL недоступна: ${parts}`)
    if (body.mongo !== 'up' || body.redis !== 'up') return warn('/api/v1/ready', parts)
    pass('/api/v1/ready', parts)
  })

  await check('Экземпляры backend', async () => {
    const seen = new Set()
    for (let i = 0; i < 12; i++) {
      const { res } = await get(`${API}/health`, { headers: { 'Cache-Control': 'no-cache' } })
      const id = res.headers.get('x-instance')
      if (id) seen.add(id)
    }
    if (seen.size === 0) return warn('Экземпляры backend', 'заголовок X-Instance не отдаётся')
    seen.size > 1 ? pass('Экземпляры backend', `${seen.size} разных X-Instance за 12 запросов`) : warn('Экземпляры backend', 'за 12 запросов ответил один экземпляр')
  })

  let eventId = null
  await check('Афиша: GET /api/v1/events', async () => {
    const { res, body } = await get(`${API}/events?limit=5`)
    if (res.status !== 200) return fail('Афиша', `HTTP ${res.status}`)
    const list = Array.isArray(body) ? body : (body?.items ?? body?.events ?? [])
    if (!list.length) return warn('Афиша', 'список мероприятий пуст (демо-данные не загружены?)')
    eventId = list[0].id
    pass('Афиша', `получено мероприятий: ${list.length}`)
  })

  await check('Категории', async () => {
    const { res, body } = await get(`${API}/categories`)
    const list = Array.isArray(body) ? body : (body?.items ?? [])
    res.status === 200 && list.length ? pass('Категории', `${list.length} шт.`) : fail('Категории', `HTTP ${res.status}`)
  })

  if (eventId) {
    await check('Карточка мероприятия', async () => {
      const { res, body } = await get(`${API}/events/${eventId}`)
      res.status === 200 && body?.title ? pass('Карточка мероприятия', `id ${eventId}`) : fail('Карточка мероприятия', `HTTP ${res.status}`)
    })
    await check('Календарь .ics', async () => {
      const { res, text } = await get(`${API}/events/${eventId}/calendar.ics`)
      res.status === 200 && text.startsWith('BEGIN:VCALENDAR') ? pass('Календарь .ics', res.headers.get('content-type') || '') : fail('Календарь .ics', `HTTP ${res.status}`)
    })
  }

  await check('Закрытый маршрут без токена', async () => {
    const { res } = await get(`${API}/auth/me`)
    res.status === 401 ? pass('GET /auth/me без токена', 'HTTP 401') : fail('GET /auth/me без токена', `ожидался 401, получен ${res.status}`)
  })

  await check('Документация API', async () => {
    const { res, body } = await get(`${BASE}/api/openapi.json`)
    res.status === 200 && body?.openapi ? pass('OpenAPI', body.info?.title || '') : fail('OpenAPI', `HTTP ${res.status}`)
  })

  const failed = results.filter((r) => r === 'FAIL').length
  const warned = results.filter((r) => r === 'WARN').length
  console.log(`\nИтого: пройдено ${results.filter((r) => r === 'OK').length}, предупреждений ${warned}, провалов ${failed}`)
  process.exit(failed ? 1 : 0)
})()

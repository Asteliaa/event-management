// Помощники сквозных тестов: вход и подготовка данных через API (пароли берутся из окружения, не из кода)
const { request } = require('@playwright/test')

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@demo.meetgrid.local'
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD
const ORGANIZER_EMAIL = process.env.E2E_ORGANIZER_EMAIL || 'organizer@demo.meetgrid.local'
const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD
const BASE = process.env.E2E_BASE_URL || 'http://localhost:5173'
const API = `${BASE}/api/v1`
const TOKEN_KEY = 'eventhub:token'

const unique = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const PASSWORD = require('node:crypto').randomBytes(12).toString('base64url').concat('Aa1')

async function api () { return request.newContext({ baseURL: BASE }) }

async function register (name) {
  const ctx = await api()
  const email = `${unique('e2e')}@example.test`
  const res = await ctx.post('/api/v1/auth/register', { data: { name, email, password: PASSWORD } })
  if (!res.ok()) throw new Error(`register ${res.status()}`)
  const body = await res.json()
  const { token, user } = body.data || body
  return { email, password: PASSWORD, token, user, name }
}

async function login (email, password) {
  const ctx = await api()
  const res = await ctx.post('/api/v1/auth/login', { data: { email, password } })
  if (!res.ok()) throw new Error(`login ${res.status()}`)
  const body = await res.json()
  return (body.data || body).token
}

const auth = (token) => ({ Authorization: `Bearer ${token}` })
const unwrap = async (res) => { const b = await res.json(); return b.data ?? b }

// Вход в браузерном контексте без формы: токен кладётся в localStorage до загрузки страницы
async function asUser (context, token) {
  await context.addInitScript(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token])
}

async function organizerToken () {
  if (!DEMO_PASSWORD) throw new Error('Задайте E2E_DEMO_PASSWORD (пароль демо-организатора из seed)')
  return login(ORGANIZER_EMAIL, DEMO_PASSWORD)
}
async function adminToken () {
  if (!ADMIN_PASSWORD) throw new Error('Задайте E2E_ADMIN_PASSWORD (пароль администратора из seed)')
  return login(ADMIN_EMAIL, ADMIN_PASSWORD)
}

// Опубликованное мероприятие организатора на завтра
async function createEvent (token, over = {}, startInMinutes = 36 * 60) {
  const ctx = await api()
  const start = new Date(Date.now() + startInMinutes * 60e3)
  const end = new Date(start.getTime() + 2 * 3600e3)
  const res = await ctx.post('/api/v1/events', {
    headers: auth(token),
    data: {
      title: unique('E2E событие '),
      description: 'Сквозной тест',
      type: 'meeting',
      timezone: 'Europe/Minsk',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      capacity: 2,
      location: { online: false, city: 'Минск', venue: 'Коворкинг' },
      ...over,
    },
  })
  if (!res.ok()) throw new Error(`create event ${res.status()} ${await res.text()}`)
  const ev = await unwrap(res)
  const pub = await ctx.post(`/api/v1/events/${ev.id}/publish`, { headers: auth(token) })
  if (!pub.ok()) throw new Error(`publish ${pub.status()}`)
  return unwrap(pub)
}

async function registerFor (token, eventId) {
  const ctx = await api()
  const form = await unwrap(await ctx.get(`/api/v1/events/${eventId}/questions`, { headers: auth(token) }))
  const res = await ctx.post(`/api/v1/events/${eventId}/registrations`, { headers: auth(token), data: { formVersion: form.formVersion } })
  if (!res.ok()) throw new Error(`registerFor ${res.status()}`)
  return unwrap(res)
}

module.exports = { unique, PASSWORD, api, register, login, auth, unwrap, asUser, organizerToken, adminToken, createEvent, registerFor, API }

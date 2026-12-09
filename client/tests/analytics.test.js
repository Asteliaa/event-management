// Аналитика Plausible (src/analytics/plausible.js): подключение только в production с VITE_PLAUSIBLE_DOMAIN,
// события воронки с правильными именами и свойствами, без персональных данных (node --test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EVENTS, PLAUSIBLE_SRC, cleanProps, loadPlausible, plausibleDomain, track } from '../src/analytics/plausible.js'

// Минимальная замена document: запоминает добавленные скрипты
const fakeDocument = () => {
  const scripts = []
  return {
    scripts,
    head: { appendChild: (el) => scripts.push(el) },
    querySelector: (sel) => scripts.find((s) => sel.includes(s.src)) || null,
    createElement: (tag) => ({ tag, attrs: {}, setAttribute (k, v) { this.attrs[k] = v } }),
  }
}

const PROD = { PROD: true, VITE_PLAUSIBLE_DOMAIN: 'meetgrid.up.railway.app' }

test('без VITE_PLAUSIBLE_DOMAIN скрипт не подключается, track ничего не делает', () => {
  for (const env of [{ PROD: true }, { PROD: true, VITE_PLAUSIBLE_DOMAIN: '  ' }, {}]) {
    const doc = fakeDocument()
    const win = {}
    assert.equal(loadPlausible({ env, doc, win }), false)
    assert.equal(doc.scripts.length, 0)
    assert.equal(win.plausible, undefined)
    assert.equal(track('View Event', { eventId: 1, type: 'webinar' }, win), false)
  }
})

test('в режиме разработки и в тестах скрипт не подключается даже с доменом', () => {
  const doc = fakeDocument()
  const win = {}
  assert.equal(plausibleDomain({ DEV: true, PROD: false, VITE_PLAUSIBLE_DOMAIN: 'meetgrid.up.railway.app' }), '')
  assert.equal(loadPlausible({ env: { DEV: true, VITE_PLAUSIBLE_DOMAIN: 'meetgrid.up.railway.app' }, doc, win }), false)
  assert.equal(doc.scripts.length, 0)
  // в node --test import.meta.env не задан: значение по умолчанию тоже выключает аналитику
  assert.equal(plausibleDomain(), '')
})

test('production с доменом: один скрипт Plausible с data-domain и очередь событий до загрузки', () => {
  const doc = fakeDocument()
  const win = {}
  assert.equal(loadPlausible({ env: PROD, doc, win }), true)
  assert.equal(loadPlausible({ env: PROD, doc, win }), true)   // повторный вызов не добавляет второй скрипт
  assert.equal(doc.scripts.length, 1)
  const [script] = doc.scripts
  assert.equal(script.src, PLAUSIBLE_SRC)
  assert.equal(script.defer, true)
  assert.equal(script.attrs['data-domain'], 'meetgrid.up.railway.app')
  // скрипт еще не загружен: событие попадает в очередь window.plausible.q
  assert.equal(track('Open Ticket', { eventId: 7 }, win), true)
  assert.deepEqual([...win.plausible.q[0]], ['Open Ticket', { props: { eventId: '7' } }])
})

test('события воронки уходят с правильными именами и свойствами (подмененный window.plausible)', () => {
  const calls = []
  const win = { plausible: (name, options) => calls.push([name, options]) }
  track('View Event', { eventId: 12, type: 'conference' }, win)
  track('Register', { eventId: 12, waitlist: false }, win)
  track('Register', { eventId: 13, waitlist: true }, win)
  track('Open Ticket', { eventId: '12' }, win)
  track('Check In', { eventId: '12' }, win)
  assert.deepEqual(calls, [
    ['View Event', { props: { eventId: '12', type: 'conference' } }],
    ['Register', { props: { eventId: '12', waitlist: false } }],
    ['Register', { props: { eventId: '13', waitlist: true } }],
    ['Open Ticket', { props: { eventId: '12' } }],
    ['Check In', { props: { eventId: '12' } }],
  ])
  assert.deepEqual(Object.keys(EVENTS), ['View Event', 'Register', 'Open Ticket', 'Check In', 'Assistant Open', 'Assistant Message', 'Assistant Event Click'])
})

test('в свойствах нет персональных данных: лишние поля отбрасываются', () => {
  const calls = []
  const win = { plausible: (name, options) => calls.push(options.props) }
  const pii = { email: 'anna@example.com', name: 'Анна', userId: 5, user: { id: 5 }, token: 'EH1.x.y', authorization: 'Bearer x' }
  for (const name of Object.keys(EVENTS)) track(name, { eventId: 1, type: 'webinar', waitlist: true, ...pii }, win)
  const forbidden = /email|name|user|token|auth|phone|password/i
  for (const props of calls) {
    for (const [key, value] of Object.entries(props)) {
      assert.doesNotMatch(key, forbidden)
      assert.ok(['eventId', 'type', 'waitlist'].includes(key))
      assert.doesNotMatch(String(value), /@|Bearer|EH1\./)
    }
  }
  assert.deepEqual(cleanProps('Check In', { eventId: 3, email: 'a@b.c' }), { eventId: '3' })
})

test('неизвестное событие и ошибка Plausible не мешают приложению', () => {
  const calls = []
  assert.equal(track('Signup', { eventId: 1 }, { plausible: (...a) => calls.push(a) }), false)
  assert.equal(calls.length, 0)
  assert.equal(track('Check In', { eventId: 1 }, { plausible: () => { throw new Error('сбой') } }), false)
})

test('события помощника: разрешены только source, action, results, from и eventId, текст сообщений отбрасывается', () => {
  assert.deepEqual(EVENTS['Assistant Open'], ['from'])
  assert.deepEqual(cleanProps('Assistant Message', { source: 'llm', action: 'search', results: '1-3', text: 'привет', message: 'привет' }), { source: 'llm', action: 'search', results: '1-3' })
  assert.deepEqual(cleanProps('Assistant Event Click', { eventId: 5, text: 'привет' }), { eventId: '5' })
  assert.deepEqual(cleanProps('Assistant Open', { from: 'home', query: 'привет' }), { from: 'home' })
})

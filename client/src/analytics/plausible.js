// Веб-аналитика Plausible (docs/analytics.md): без cookies и персональных данных, данные хранятся в ЕС.
//
// Скрипт подключается только в production-сборке и только если задан VITE_PLAUSIBLE_DOMAIN
// (домен сайта в Plausible). В разработке, в тестах и в CI скрипта нет, и запросов к Plausible не бывает.
// Используется сниппет Plausible с атрибутом data-domain: просмотры страниц он считает сам, в том числе
// переходы React Router (скрипт перехватывает history.pushState), поэтому вручную отправляются только события воронки.

export const PLAUSIBLE_SRC = 'https://plausible.io/js/script.js'

// События воронки и разрешенные свойства каждого. Другие свойства отбрасываются:
// email, имя, id пользователя и токены в аналитику не попадают даже по ошибке вызывающего кода
export const EVENTS = {
  'View Event': ['eventId', 'type'],
  Register: ['eventId', 'waitlist'],
  'Open Ticket': ['eventId'],
  'Check In': ['eventId'],
  // помощник Грид: текст сообщений в аналитику не передается
  'Assistant Open': ['from'],
  'Assistant Message': ['source', 'action', 'results'],
  'Assistant Event Click': ['eventId'],
}

// Домен сайта или '' (аналитика выключена)
export function plausibleDomain (env = import.meta.env ?? {}) {
  if (!env.PROD) return ''
  return String(env.VITE_PLAUSIBLE_DOMAIN || '').trim()
}

// Подключение скрипта. Сначала ставится очередь window.plausible (из сниппета Plausible): события,
// отправленные до загрузки скрипта, не теряются. Возвращает true, если аналитика включена
export function loadPlausible ({ env = import.meta.env ?? {}, doc = globalThis.document, win = globalThis.window } = {}) {
  const domain = plausibleDomain(env)
  if (!domain || !doc || !win) return false
  win.plausible = win.plausible || function plausible () {
    (win.plausible.q = win.plausible.q || []).push(arguments)
  }
  if (!doc.querySelector(`script[src="${PLAUSIBLE_SRC}"]`)) {
    const script = doc.createElement('script')
    script.defer = true
    script.setAttribute('data-domain', domain)
    script.src = PLAUSIBLE_SRC
    doc.head.appendChild(script)
  }
  return true
}

// Только разрешенные свойства события; значения – строки или true/false
export function cleanProps (name, props = {}) {
  const allowed = EVENTS[name] || []
  const clean = {}
  for (const key of allowed) {
    const value = props[key]
    if (value === undefined || value === null) continue
    clean[key] = typeof value === 'boolean' ? value : String(value)
  }
  return clean
}

// Событие воронки. Ничего не делает, если Plausible не подключен или имя события неизвестно.
// Ошибки аналитики не должны мешать работе приложения
export function track (name, props = {}, win = globalThis.window) {
  if (!EVENTS[name] || typeof win?.plausible !== 'function') return false
  try {
    win.plausible(name, { props: cleanProps(name, props) })
    return true
  } catch {
    return false
  }
}

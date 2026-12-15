export const PLAUSIBLE_SRC = 'https://plausible.io/js/script.js'

export const EVENTS = {
  'View Event': ['eventId', 'type'],
  Register: ['eventId', 'waitlist'],
  'Open Ticket': ['eventId'],
  'Check In': ['eventId'],
  'Assistant Open': ['from'],
  'Assistant Message': ['source', 'action', 'results'],
  'Assistant Event Click': ['eventId'],
}

export function plausibleDomain (env = import.meta.env ?? {}) {
  if (!env.PROD) return ''
  return String(env.VITE_PLAUSIBLE_DOMAIN || '').trim()
}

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

export function track (name, props = {}, win = globalThis.window) {
  if (!EVENTS[name] || typeof win?.plausible !== 'function') return false
  try {
    win.plausible(name, { props: cleanProps(name, props) })
    return true
  } catch {
    return false
  }
}

const config = require('../config')
const brand = require('../config/brand')

const CRLF = '\r\n'
const DOMAIN = brand.icsUidDomain

const utc = (date) => new Date(date).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

const escapeText = (value = '') => String(value)
  .replace(/\\/g, '\\\\')
  .replace(/;/g, '\\;')
  .replace(/,/g, '\\,')
  .replace(/\r\n|\r|\n/g, '\\n')

const fold = (line) => {
  const out = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8')
    const limit = out.length === 0 ? 75 : 74
    if (bytes + size > limit) {
      out.push(current)
      current = ''
      bytes = 0
    }
    current += ch
    bytes += size
  }
  out.push(current)
  return out.join(`${CRLF} `)
}

const isOffline = (event) => !event.location?.online

const eventUrl = (event) => `${config.appUrl}/events/${event.id}`

const eventToIcs = (event, now = new Date()) => {
  const start = new Date(event.startsAt)
  const end = event.endsAt ? new Date(event.endsAt) : new Date(start.getTime() + 3600e3)
  const description = [event.description, `Карточка мероприятия: ${eventUrl(event)}`]
    .filter(Boolean).join('\n\n')
  const place = [event.location?.city, event.location?.venue].filter(Boolean).join(', ')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
        `PRODID:${brand.icsProdId}`,
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:event-${event.id}@${DOMAIN}`,
        `DTSTAMP:${utc(now)}`,
        `DTSTART:${utc(start)}`,
        `DTEND:${utc(end)}`,
        `SUMMARY:${escapeText(event.title)}`,
        `DESCRIPTION:${escapeText(description)}`,
        `URL:${eventUrl(event)}`,
        ...(isOffline(event) && place ? [`LOCATION:${escapeText(place)}`] : []),
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'TRIGGER:-P1D',
        `DESCRIPTION:${escapeText(`Завтра: ${event.title}`)}`,
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR'
  ]
  return lines.map(fold).join(CRLF) + CRLF
}

module.exports = { eventToIcs, escapeText, fold, utc }

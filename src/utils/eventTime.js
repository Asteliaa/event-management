const formatters = new Map()
const fmt = (options, timeZone) => {
  const key = JSON.stringify([options, timeZone])
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat('ru-RU', { ...options, timeZone }))
  return formatters.get(key)
}

const formatEventMoment = (date, timeZone) => {
  const moment = new Date(date)
  const day = fmt({ day: 'numeric', month: 'long', year: 'numeric' }, timeZone).format(moment)
  const time = fmt({ hour: '2-digit', minute: '2-digit' }, timeZone).format(moment)
  const offset = fmt({ timeZoneName: 'short' }, timeZone).formatToParts(moment).find((p) => p.type === 'timeZoneName')?.value
  return `${day}, ${time} (${timeZone}${offset ? `, ${offset}` : ''})`
}

module.exports = { formatEventMoment }

// Границы периода для параметров from/to запроса (понедельник – воскресенье, локальное время)
export function periodRange (period, now = new Date()) {
  if (!period) return {}
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const monday = new Date(day)
  monday.setDate(day.getDate() - ((day.getDay() + 6) % 7))
  let from
  let to
  if (period === 'week') { from = day; to = new Date(monday); to.setDate(monday.getDate() + 7) } else if (period === 'next-week') { from = new Date(monday); from.setDate(monday.getDate() + 7); to = new Date(from); to.setDate(from.getDate() + 7) } else if (period === 'month') { from = day; to = new Date(day.getFullYear(), day.getMonth() + 1, 1) } else return {}
  return { from: from.toISOString(), to: to.toISOString() }
}

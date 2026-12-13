import { useState } from 'react'
import { Link } from 'react-router'
import { Plus } from 'lucide-react'
import { useFetch } from '../../hooks/useFetch.js'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { adminApi } from '../../api/index.js'
import { ErrorState, Spinner } from '../../components/ui/index.jsx'
import { TYPE_LABELS, formatEventMoment, formatShort } from '../../utils/format.js'

function Bars ({ items, label, value, color, dot, lead = false }) {
  const max = Math.max(...items.map(value), 1)
  return (
    <ul className='bars'>
      {items.map((item, i) => (
        <li key={label(item)}>
          <span className='bars__label'>{dot && <i className='dot-legend' style={{ background: color?.(item) }} />}{label(item)}</span>
          <span className='bars__track'><span className={`bars__fill ${lead && value(item) === max ? 'is-lead' : ''}`} style={{ width: `${(value(item) / max) * 100}%`, background: color?.(item) }} /></span>
          <span className='bars__value'>{value(item)}</span>
        </li>
      ))}
    </ul>
  )
}

export default function Dashboard () {
  useDocumentTitle('Админ-панель')
  const { data, loading, error, reload } = useFetch(() => adminApi.stats(), [])
  const [now] = useState(() => Date.now()) // момент открытия страницы, чтобы отрисовка оставалась чистой
  if (loading && !data) return <Spinner />
  if (error) return <ErrorState message={error} onRetry={reload} />
  const { totals } = data

  const kpis = [
    { label: 'Мероприятий', value: totals.events },
    { label: 'Пользователей', value: totals.users },
    { label: 'Регистраций', value: totals.registrations },
    { label: 'Напоминаний', value: totals.remindersSent },
  ]

  // последние 14 дней, включая дни без регистраций
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now - (13 - i) * 864e5)
    const key = d.toISOString().slice(0, 10)
    return { key, label: formatShort(d), count: data.timeline.find((t) => t.date === key)?.count || 0 }
  })
  const maxDay = Math.max(...days.map((d) => d.count), 1)
  const activeDays = days.filter((d) => d.count > 0)

  return (
    <div className='stack'>
      <div className='page__head page__head--row'>
        <h1>Обзор</h1>
        <Link to='/admin/events/new' className='btn btn--primary'><Plus size={20} /> Новое мероприятие</Link>
      </div>
      <div className='kpis'>
        {kpis.map(({ label, value }) => (
          <div key={label} className='card kpi'>
            <span className='kpi__label'>{label}</span>
            <span className='kpi__value'>{value.toLocaleString('ru-RU')}</span>
          </div>
        ))}
      </div>

      <div className='card panel'>
        <div className='panel__title-row'>
          <h2 className='panel__title'>Регистрации за 14 дней</h2>
          <span className='muted small'>последняя неделя выделена</span>
        </div>
        {activeDays.length < 2
          ? (
              <p className='chart-empty'>
                {activeDays.length === 0
                  ? 'За 14 дней регистраций не было'
                  : `Все регистрации за 14 дней пришли в один день, ${activeDays[0].label}: ${activeDays[0].count.toLocaleString('ru-RU')}. График появится, когда будут данные хотя бы за два дня`}
              </p>
            )
          : (
              <div className='columns' role='img' aria-label='График регистраций по дням'>
                {days.map((d) => (
                  <div key={d.key} className={`columns__col ${days.indexOf(d) >= 7 ? 'is-last' : ''}`} title={`${d.label}: ${d.count}`}>
                    <span className='columns__value'>{d.count || ''}</span>
                    <span className='columns__bar' style={{ height: `${(d.count / maxDay) * 100}%` }} />
                    <span className='columns__label'>{d.label.split(' ')[0]}</span>
                  </div>
                ))}
              </div>
            )}
      </div>

      <div className='grid grid--2 grid--top'>
        <div className='card panel'>
          <h2 className='panel__title'>По форматам</h2>
          <Bars items={data.byType} label={(t) => TYPE_LABELS[t.type]} value={(t) => t.events} color={(t) => `var(--${{ conference: 'conf', webinar: 'web', meeting: 'meet' }[t.type]})`} dot />
          <p className='muted small'>Мероприятий каждого формата</p>
        </div>
        <div className='card panel'>
          <h2 className='panel__title'>По категориям</h2>
          <Bars items={data.byCategory} label={(c) => c.name} value={(c) => c.seats} lead />
          <p className='muted small'>Занято мест</p>
        </div>
      </div>

      <div className='card panel'>
        <h2 className='panel__title'>Самые популярные предстоящие</h2>
        <table className='table'>
          <thead><tr><th>Мероприятие</th><th>Дата</th><th>Занято</th></tr></thead>
          <tbody>
            {data.topEvents.map((e) => (
              <tr key={e.id}>
                <td><Link to={`/events/${e.id}`}>{e.title}</Link></td>
                <td>{formatEventMoment(e.startsAt, e.timezone, { date: 'short' })}</td>
                <td>{e.seatsTaken}{e.capacity ? ` / ${e.capacity}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

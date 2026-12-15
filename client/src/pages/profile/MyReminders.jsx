import { Link } from 'react-router'
import { BellRing, Check, Trash2 } from 'lucide-react'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { useFetch } from '../../hooks/useFetch.js'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { remindersApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { ErrorState, Spinner } from '../../components/ui/index.jsx'
import { formatDateTime, formatEventMoment, formatOffset } from '../../utils/format.js'

export default function MyReminders () {
  useDocumentTitle('Напоминания')
  const { notify } = useNotifications()
  const { data, loading, error, reload, setData } = useFetch(() => remindersApi.list(), [])

  async function remove (id) {
    const prev = data
    setData((list) => list.filter((r) => r.id !== id))
    try {
      await remindersApi.remove(id)
    } catch (err) {
      setData(prev)
      notify(getErrorMessage(err), 'error')
    }
  }

  if (loading && !data) return <Spinner />
  if (error) return <ErrorState message={error} onRetry={reload} />
  const pending = data.filter((r) => r.status === 'pending' && r.event).sort((a, b) => new Date(a.remindAt) - new Date(b.remindAt))
  const sent = data.filter((r) => r.status === 'sent' && r.event)

  return (
    <section className='grid grid--2'>
      <div className='card panel'>
        <h2 className='panel__title'><BellRing size={20} /> Запланированные ({pending.length})</h2>
        {pending.length === 0 && <p className='muted'>Нет запланированных напоминаний. Они создаются автоматически при регистрации.</p>}
        <ul className='reminders'>
          {pending.map((r) => (
            <li key={r.id} className='reminder'>
              <span className='reminder__icon'><BellRing size={16} /></span>
              <span className='reminder__text'>
                <Link to={`/events/${r.event.id}`}><b>{r.event.title}</b></Link>
                <small>{formatOffset(r.offsetMinutes)} до начала, придет {formatDateTime(r.remindAt)} (по вашему времени){r.kind === 'auto' && ', автоматически'}</small>
              </span>
              <button type='button' className='icon-btn icon-btn--sm' onClick={() => remove(r.id)} aria-label='Удалить'><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      </div>
      <div className='card panel'>
        <div className='panel__title-row'>
          <h2 className='panel__title'><Check size={20} /> Полученные ({sent.length})</h2>
          <Link to='/notifications' className='link-btn'>Все уведомления</Link>
        </div>
        {sent.length === 0 && <p className='muted'>Здесь появятся напоминания, когда наступит их время.</p>}
        <ul className='reminders'>
          {sent.map((r) => (
            <li key={r.id} className='reminder reminder--sent'>
              <span className='reminder__icon'><Check size={16} /></span>
              <span className='reminder__text'>
                <Link to={`/events/${r.event.id}`}><b>{r.event.title}</b></Link>
                <small>Отправлено {formatDateTime(r.sentAt)}, начало {formatEventMoment(r.event.startsAt, r.event.timezone, { date: 'long' })}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

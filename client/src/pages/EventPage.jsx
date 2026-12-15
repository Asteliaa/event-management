import { useEffect } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { CalendarPlus, Heart, Link2, Lock, Pencil } from 'lucide-react'
import { useFetch } from '../hooks/useFetch.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { authApi, eventsApi } from '../api/index.js'
import { getErrorMessage } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useNotifications } from '../context/NotificationContext.jsx'
import { useSocket } from '../context/SocketContext.jsx'
import EventCover from '../components/events/EventCover.jsx'
import EventRow from '../components/events/EventCard.jsx'
import EventHead from '../components/events/EventHead.jsx'
import EventAbout from '../components/events/EventAbout.jsx'
import EventChat from '../components/events/EventChat.jsx'
import ReminderPanel from '../components/events/ReminderPanel.jsx'
import RegistrationPanel from '../components/events/RegistrationPanel.jsx'
import ManagePanel from '../components/events/ManagePanel.jsx'
import AnnouncementsPanel from '../components/events/AnnouncementsPanel.jsx'
import { anchorFromHash } from '../utils/announcements.js'
import { ErrorState, Spinner } from '../components/ui/index.jsx'
import { track } from '../analytics/plausible.js'

export default function EventPage () {
  const { id } = useParams()
  const location = useLocation()
  const { isAuthenticated, isAdmin, user } = useAuth()
  const { notify } = useNotifications()
  const { data: event, loading, error, reload, setData } = useFetch((signal) => eventsApi.get(id, signal), [id, user?.id])
  const { data: similar } = useFetch(() => eventsApi.similar(id), [id])
  const { socket } = useSocket()

  // Изменения мероприятия в реальном времени: перенос, отмена, снятие с публикации, места, отмена участия.
  // В событиях нет персональных данных и ссылки подключения, поэтому карточка запрашивается заново
  useEffect(() => {
    if (!socket) return undefined
    const same = (eventId) => String(eventId) === String(id)
    const handlers = {
      'event:updated': ({ event: e }) => same(e.id) && reload(),
      'event:deleted': ({ id: eventId }) => same(eventId) && reload(),
      'registration:created': ({ eventId }) => same(eventId) && reload(),
      'registration:cancelled': ({ eventId }) => same(eventId) && reload(),
      'chat:revoked': ({ eventId }) => same(eventId) && reload(),
    }
    Object.entries(handlers).forEach(([name, fn]) => socket.on(name, fn))
    return () => Object.entries(handlers).forEach(([name, fn]) => socket.off(name, fn))
  }, [socket, id, reload])
  useDocumentTitle(event?.title || 'Мероприятие')
  // аналитика: открыта карточка мероприятия (один раз на мероприятие, без данных пользователя)
  const viewedId = event?.id
  const viewedType = event?.type
  useEffect(() => {
    if (viewedId) track('View Event', { eventId: viewedId, type: viewedType })
  }, [viewedId, viewedType])

  async function toggleFavorite () {
    const next = !event.isFavorite
    setData((e) => ({ ...e, isFavorite: next }))    // оптимистичное обновление
    try {
      await (next ? authApi.addFavorite(id) : authApi.removeFavorite(id))
      notify(next ? 'Добавлено в избранное' : 'Удалено из избранного', 'success', { duration: 2500 })
    } catch (err) {
      setData((e) => ({ ...e, isFavorite: !next }))
      notify(getErrorMessage(err), 'error')
    }
  }

  async function copyLink () {
    try {
      await navigator.clipboard.writeText(window.location.href)
      notify('Ссылка скопирована', 'success', { duration: 2500 })
    } catch {
      notify('Не удалось скопировать ссылку', 'error')
    }
  }

  if (loading && !event) return <div className='container page'><Spinner /></div>
  if (error) return <div className='container page'><ErrorState message={error} onRetry={reload} /></div>

  // признак рассчитывает сервер (администратор или организатор-владелец); права действий проверяются там же
  const { canManage } = event
  const canChat = isAuthenticated && (event.myRegistration || canManage)

  return (
    <div className='event-page container'>
      <nav className='crumbs' aria-label='Путь'>
        <Link to='/events'>Афиша</Link> <span aria-hidden='true'>/</span> <Link to={`/events?type=${event.type}`}>{{ conference: 'Конференции', webinar: 'Вебинары', meeting: 'Встречи' }[event.type]}</Link>
      </nav>

      <EventHead event={event} />

      <div className='event-page__layout'>
        <article className='event-page__main'>
          <EventCover event={event} />

          <div className='event-page__actions'>
            {isAuthenticated && (
              <button type='button' className={`btn btn--secondary btn--sm ${event.isFavorite ? 'is-favorite' : ''}`} onClick={toggleFavorite} aria-pressed={event.isFavorite}>
                <Heart size={16} fill={event.isFavorite ? 'currentColor' : 'none'} /> {event.isFavorite ? 'В избранном' : 'В избранное'}
              </button>
            )}
            {/* файл календаря отдается только для опубликованного мероприятия с датой */}
            {event.status === 'published' && event.startsAt && (
              <a className='btn btn--secondary btn--sm' href={eventsApi.calendarUrl(event.id)} download><CalendarPlus size={16} /> Добавить в календарь</a>
            )}
            <button type='button' className='btn btn--secondary btn--sm' onClick={copyLink}><Link2 size={16} /> Скопировать ссылку</button>
            {canManage && <Link className='btn btn--secondary btn--sm' to={isAdmin ? `/admin/events/${event.id}/edit` : `/organizer/events/${event.id}/edit`}><Pencil size={16} /> Редактировать</Link>}
          </div>

          <EventAbout event={event} canManage={canManage} />

          {/* объявления: участникам, ожидающим (только для листа ожидания), организатору и администратору */}
          {isAuthenticated && (canManage || event.myRegistration || event.myWaitlist || anchorFromHash(location.hash)) && <AnnouncementsPanel event={event} />}

          {canChat && <EventChat eventId={event.id} />}
          {isAuthenticated && !canChat && event.phase !== 'finished' && event.status !== 'draft' && (
            <p className='card hint-box'><Lock size={20} /> Чат участников откроется после регистрации.</p>
          )}
        </article>

        <aside className='event-page__aside'>
          {canManage && <ManagePanel event={event} onChange={setData} />}
          <RegistrationPanel event={event} onChange={setData} onReload={reload} />
          {isAuthenticated && event.myRegistration && event.status === 'published' && (
            <ReminderPanel
              event={event}
              reminders={event.myReminders || []}
              onChange={(myReminders) => setData((e) => ({ ...e, myReminders }))}
            />
          )}
        </aside>
      </div>

      {similar?.length > 0 && (
        <section className='section'>
          <div className='section__head'><h2>Похожие мероприятия</h2></div>
          <div className='ev-grid'>{similar.map((e) => <EventRow key={e.id} event={e} />)}</div>
        </section>
      )}
    </div>
  )
}

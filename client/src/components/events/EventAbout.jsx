import { Link } from 'react-router'
import { Video } from 'lucide-react'
import { safeHref } from '../../utils/safeHref.js'

// Описание мероприятия, ссылка на трансляцию (участникам и управляющим) и теги
export default function EventAbout ({ event, canManage }) {
  return (
    <section className='card prose'>
      <h2>О мероприятии</h2>
      {(event.description || 'Организатор пока не добавил описание.').split('\n').map((p, i) => <p key={i}>{p}</p>)}
      {event.location?.online && event.location.url && (event.myRegistration || canManage) && (
        <p className='notice'><Video size={16} /> Трансляция: {safeHref(event.location.url) ? <a href={safeHref(event.location.url)} target='_blank' rel='noopener noreferrer'>{event.location.url}</a> : event.location.url}</p>
      )}
      {event.tags?.length > 0 && (
        <div className='tags'>
          {event.tags.map((t) => <Link key={t} to={`/events?search=${encodeURIComponent(t)}`} className='tag'>#{t}</Link>)}
        </div>
      )}
    </section>
  )
}

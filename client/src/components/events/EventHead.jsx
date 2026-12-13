import { CalendarDays, MapPin, User, Video } from 'lucide-react'
import { CategoryMark } from './EventCard.jsx'
import Poster from './Poster.jsx'
import { TYPE_LABELS, formatEventMoment, formatInBrowserZone, placeOf, sameOffset } from '../../utils/format.js'

// Шапка страницы мероприятия: тип, категория, статусы, название, дата, место, организатор
export default function EventHead ({ event }) {
  const tz = event.timezone
  return (
    <header className={`event-head event-head--${event.type}`}>
      <Poster event={event} generatedOnly className='poster--band' />
      <div className='event-head__text'>
        <p className='event-row__kicker'>
          <span className={`type type--${event.type}`}>{TYPE_LABELS[event.type]}</span>
          <CategoryMark category={event.category} />
          {event.status === 'cancelled' && <span className='flag flag--danger'>Отменено</span>}
          {event.status === 'draft' && <span className='flag'>Черновик</span>}
          {event.status === 'published' && event.phase === 'live' && <span className='flag'>Идет сейчас</span>}
        </p>
        <h1 className='event-head__title'>{event.title}</h1>
        <ul className='event-meta'>
          <li>
            <CalendarDays size={16} />
            {event.startsAt
              ? (
                  <span>
                    {formatEventMoment(event.startsAt, tz, { date: 'long', zone: false })}{event.endsAt && `–${formatEventMoment(event.endsAt, tz, { zone: false })}`}
                    <small className='muted'> ({tz})</small>
                    {!sameOffset(event.startsAt, tz) && <small className='muted'> · по вашему времени {formatInBrowserZone(event.startsAt)}</small>}
                  </span>
                )
              : <span>Дата не назначена</span>}
          </li>
          <li>{event.location?.online ? <Video size={16} /> : <MapPin size={16} />}<span>{placeOf(event)}</span></li>
          <li><User size={16} /><span>{event.organizer?.name || 'MeetGrid'}</span></li>
        </ul>
      </div>
    </header>
  )
}

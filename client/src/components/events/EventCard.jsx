import { Link } from 'react-router'
import { Heart, MapPin, Video } from 'lucide-react'
import {
  TYPE_LABELS, eventDateParts, eventDayMonth, eventWeekdayTime, placeOf, seatsLeftText,
} from '../../utils/format.js'
import { useFavorites } from '../../context/FavoritesContext.jsx'
import Poster from './Poster.jsx'

// Дата в виде крупного числа: число, месяц и день недели
// Дата – по поясу мероприятия (tz); у черновика даты может не быть
export function DateBlock ({ date, tz, size = 'md' }) {
  if (!date) {
    return (
      <span className={`date-block date-block--${size}`}>
        <span className='date-block__day'>—</span>
        <span className='date-block__wd'>дата не задана</span>
      </span>
    )
  }
  const parts = eventDateParts(date, tz)
  return (
    <span className={`date-block date-block--${size}`}>
      <span className='date-block__month'>{parts.month.replace('.', '')}</span>
      <span className='date-block__day'>{parts.day}</span>
      <span className='date-block__wd'>{parts.weekday}</span>
    </span>
  )
}

// Полоса мест 8 px, подпись «180/200» и текст «Осталось N мест»; цвет полосы – цвет формата
// quietLabel – в карточках афиши подпись «Осталось N мест» нужна, только когда мест мало: полоса и счётчик уже всё говорят
export function SeatsBar ({ event, quietLabel = false }) {
  if (!event.capacity) return <span className='seats seats--free'>Без ограничения мест</span>
  const percent = Math.min(100, Math.round((event.seatsTaken / event.capacity) * 100))
  const left = event.seatsLeft
  return (
    <span className={`seats seats--${event.type} ${left === 0 ? 'seats--full' : percent >= 85 ? 'seats--few' : ''}`}>
      <span className='seats__row'>
        <span className='seats__bar' role='img' aria-label={`Занято ${event.seatsTaken} из ${event.capacity} мест`}><span style={{ width: `${percent}%` }} /></span>
        <span className='seats__count'>{event.seatsTaken}/{event.capacity}</span>
      </span>
      {(!quietLabel || left === 0 || percent >= 80) && <span className='seats__label'>{left === 0 ? 'Мест нет, можно встать в очередь' : seatsLeftText(left)}</span>}
    </span>
  )
}

export function CategoryMark ({ category }) {
  if (!category) return null
  return <span className='cat-mark' style={{ '--cat': category.color }}>{category.name}</span>
}

export function TypeBadge ({ type }) {
  return <span className={`type type--${type}`}>{TYPE_LABELS[type]}</span>
}

// Сердечко «в избранное»: у гостя ведёт на вход
function FavoriteButton ({ eventId, title }) {
  const { ids, toggle, enabled } = useFavorites()
  const on = ids.has(eventId)
  if (!enabled) {
    return <Link to='/login' className='fav' aria-label={`Войти, чтобы добавить в избранное: ${title}`}><Heart size={20} /></Link>
  }
  return (
    <button type='button' className={`fav ${on ? 'is-on' : ''}`} aria-pressed={on} aria-label={on ? `Убрать из избранного: ${title}` : `В избранное: ${title}`} onClick={() => toggle(eventId)}>
      <Heart size={20} fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

// Карточка мероприятия: плашка формата, сердечко, крупная дата, название, место, места.
// compact – строка для боковых списков
export default function EventRow ({ event, compact = false, preview = false }) {
  const cancelled = event.status === 'cancelled'
  if (compact) {
    return (
      <Link to={`/events/${event.id}`} className={`event-row event-row--compact ${cancelled ? 'is-cancelled' : ''}`}>
        <DateBlock date={event.startsAt} tz={event.timezone} size='sm' />
        <span className='event-row__main'>
          <span className='event-row__kicker'><TypeBadge type={event.type} /></span>
          <span className='event-row__title'>{event.title}</span>
          <span className='event-row__place'><span>{event.location?.online ? <Video size={16} /> : <MapPin size={16} />} {placeOf(event)}</span></span>
        </span>
      </Link>
    )
  }
  return (
    <article className={`ev-card ${cancelled ? 'is-cancelled' : ''}`}>
      <Poster event={event} />
      <div className='ev-card__top'>
        <span className='ev-card__badges'>
          <TypeBadge type={event.type} />
          {cancelled && <span className='flag flag--danger'>Отменено</span>}
        </span>
        {preview ? <span className='fav' aria-hidden='true'><Heart size={20} /></span> : <FavoriteButton eventId={event.id} title={event.title} />}
      </div>
      <Link to={`/events/${event.id}`} className='ev-card__link'>
        {event.startsAt
          ? (
              <span className='ev-card__date'>
                <span className='display'>{eventDayMonth(event.startsAt, event.timezone)}</span>
                <span className='ev-card__when'>{eventWeekdayTime(event.startsAt, event.timezone)}</span>
              </span>
            )
          : <span className='ev-card__when'>Дата не задана</span>}
        <span className='ev-card__title'>{event.title}</span>
        <span className='ev-card__place'>{event.location?.online ? <Video size={16} /> : <MapPin size={16} />} {placeOf(event)}</span>
      </Link>
      <SeatsBar event={event} quietLabel />
    </article>
  )
}

export function EventRowSkeleton ({ compact = false }) {
  return (
    <div className={compact ? 'event-row event-row--compact skeleton' : 'ev-card skeleton'} aria-hidden='true'>
      <span className='event-row__main'>
        <span className='skeleton__line' style={{ width: '30%' }} />
        <span className='skeleton__line skeleton__line--lg' style={{ width: '70%' }} />
        <span className='skeleton__line' style={{ width: '45%' }} />
      </span>
    </div>
  )
}

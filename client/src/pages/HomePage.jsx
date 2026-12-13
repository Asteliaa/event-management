import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, QrCode } from 'lucide-react'
import { useFetch } from '../hooks/useFetch.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useAuth } from '../context/AuthContext.jsx'
import { authApi, eventsApi, registrationsApi } from '../api/index.js'
import EventRow, { EventRowSkeleton, TypeBadge } from '../components/events/EventCard.jsx'
import { ErrorState } from '../components/ui/index.jsx'
import GridIntro from '../components/assistant/GridIntro.jsx'
import { HeroStar } from '../components/ui/Star.jsx'
import { eventDayMonth, eventWeekdayTime, placeOf, seatsLeftText } from '../utils/format.js'

const DAY_NAMES = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const FORMAT_FILTERS = [['', 'Все'], ['conference', 'Конференции'], ['webinar', 'Вебинары'], ['meeting', 'Встречи']]
const STEPS = [
  ['Записаться', 'Если мест нет, встаньте в очередь: освободившееся место достанется вам автоматически'],
  ['Получить билет', 'QR-код и файл .ics для календаря'],
  ['Пройти по QR', 'Организатор сканирует код телефоном'],
]

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// Семь дней, начиная с сегодняшнего: фильтр по датам идёт через from/to афиши
function weekDays (now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

function WeekStrip ({ days, events }) {
  const dayKey = (e) => isoDay(new Date(e.startsAt))
  return (
    <div className='week-strip'>
      {days.map((d) => {
        const types = [...new Set(events.filter((e) => dayKey(e) === isoDay(d)).map((e) => e.type))]
        const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
        return (
          <Link
            key={d.toISOString()} className='week-day' to={`/events?from=${isoDay(d)}&to=${isoDay(next)}`}
          >
            <span className='week-day__name'>{DAY_NAMES[d.getDay()]}</span>
            <span className='week-day__num'>{String(d.getDate()).padStart(2, '0')}</span>
            <span className='sr-only'>{MONTHS[d.getMonth()]}: {types.length ? 'есть мероприятия' : 'мероприятий нет'}</span>
            <span className='week-day__dots' aria-hidden='true'>
              {types.length ? types.map((t) => <i key={t} className={`dot dot--${t}`} />) : <i className='dot' />}
            </span>
          </Link>
        )
      })}
    </div>
  )
}

function NextTile ({ event, loading }) {
  // пока данные грузятся, место занято пустой плиткой: правая колонка не сдвигается
  if (!event) return loading ? <div className='tile tile--next' aria-hidden='true' /> : null
  return (
    <Link to={`/events/${event.id}`} className='tile tile--next'>
      <span className='tile__row'>
        <span className='tile__tags'><span className='muted'>Скоро</span> <TypeBadge type={event.type} /></span>
        {event.capacity > 0 && <b className='tnum'>{seatsLeftText(event.seatsLeft)}</b>}
      </span>
      <span className='tile__title'>{event.title}</span>
      <span className='tile__row tile__row--end'>
        <span>
          <span className='display tile__date'>{eventDayMonth(event.startsAt, event.timezone)}</span>
          <span className='muted tile__sub'>{placeOf(event)}</span>
        </span>
        <span className='round-arrow' aria-hidden='true'><ArrowUpRight size={20} /></span>
      </span>
    </Link>
  )
}

function OnlineTile ({ events }) {
  return (
    <section className='tile tile--online' aria-labelledby='online-title'>
      <span className='tile__row'>
        <h2 id='online-title' className='tile__h'>Онлайн, из любого города</h2>
        <span className='type type--webinar'>Вебинар</span>
      </span>
      <ul className='mini-list'>
        {events.map((e) => (
          <li key={e.id}>
            <Link to={`/events/${e.id}`}><b className='tnum'>{eventDayMonth(e.startsAt, e.timezone)}</b> <span>{e.title}</span></Link>
          </li>
        ))}
        {events.length === 0 && <li className='muted'>Онлайн-вебинаров пока нет</li>}
      </ul>
      <span className='tile__row tile__row--end'>
        <span className='muted'>Ссылка на трансляцию придёт в билете</span>
        <Link to='/events?type=webinar&online=true' className='round-arrow' aria-label='Все онлайн-вебинары'><ArrowUpRight size={20} /></Link>
      </span>
    </section>
  )
}

// Блок билета: у вошедшего – ближайший настоящий билет с QR, у гостя – пояснение, как он выглядит
function TicketBlock ({ nearest }) {
  const { isAuthenticated } = useAuth()
  const regs = useFetch(() => (isAuthenticated ? authApi.myRegistrations({ when: 'upcoming' }) : Promise.resolve([])), [isAuthenticated])
  const mine = regs.data?.find((r) => r.status === 'registered' && r.event.status === 'published')
  const ticket = useFetch(() => (mine ? registrationsApi.ticket(mine.id) : Promise.resolve(null)), [mine?.id])
  const event = mine?.event || nearest
  if (!event) return null
  const qr = ticket.data?.qr ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ticket.data.qr)}` : null

  return (
    <div className='ticket-card'>
      <div className='ticket-card__main'>
        <span className='tile__row'>
          <b>{mine ? 'Ваш билет' : 'Так выглядит билет'}</b>
          <TypeBadge type={event.type} />
        </span>
        <span className='ticket-card__title'>{event.title}</span>
        <span className='ticket-card__when'>
          <span className='display'>{eventDayMonth(event.startsAt, event.timezone)}</span>
          <span>{eventWeekdayTime(event.startsAt, event.timezone)}<br />{placeOf(event)}</span>
        </span>
        <span className='row'>
          {mine
            ? <Link to={`/tickets/${mine.id}`} className='btn btn--primary'>Открыть билет</Link>
            : <Link to={`/events/${event.id}`} className='btn btn--primary'>Записаться</Link>}
          <Link to={mine ? '/profile' : '/events'} className='btn btn--secondary'>{mine ? 'Все билеты' : 'Вся афиша'}</Link>
        </span>
      </div>
      <div className='ticket-card__cut' aria-hidden='true' />
      <div className='ticket-card__qr'>
        {qr
          ? <img src={qr} alt='QR-код билета' width='152' height='152' />
          : <span className='ticket-card__placeholder' aria-hidden='true'><QrCode size={72} /></span>}
        <b>{mine ? 'Покажите на входе' : 'QR-код появится после записи'}</b>
      </div>
    </div>
  )
}

export default function HomePage () {
  useDocumentTitle('')
  const days = useMemo(() => weekDays(), [])
  const [format, setFormat] = useState('')
  const range = `${days[0].getDate()}–${days[6].getDate()} ${MONTHS[days[6].getMonth()]}`
  const week = useFetch((signal) => eventsApi.list({ limit: 50, from: days[0].toISOString(), to: new Date(days[6].getFullYear(), days[6].getMonth(), days[6].getDate() + 1).toISOString() }, signal), [])
  const soon = useFetch((signal) => eventsApi.list({ limit: 6, ...(format && { type: format }) }, signal), [format])
  const online = useFetch((signal) => eventsApi.list({ limit: 2, type: 'webinar', online: 'true' }, signal), [])
  const nearest = soon.data?.data?.[0] || week.data?.data?.[0]

  return (
    <div className='container page home'>
      <section className='home-top'>
        <div className='page-hero home-hero'>
          <HeroStar size={200} />
          <div className='home-hero__text'>
            <h1 className='display-title display-title--xl'>Куда пойти на этой неделе</h1>
            <p>Встречи, вебинары и конференции студенческих сообществ Минска. Запишитесь, и билет с QR-кодом сохранится в профиле.</p>
          </div>
          <div>
            <div className='home-hero__range'><b>{range}</b><Link to='/events'>Вся афиша</Link></div>
            {week.error ? <ErrorState message={week.error} onRetry={week.reload} /> : <WeekStrip days={days} events={week.data?.data || []} />}
          </div>
        </div>
        <NextTile event={nearest} loading={soon.loading || week.loading} />
        <OnlineTile events={online.data?.data || []} />
      </section>

      <GridIntro />

      <section className='section' aria-labelledby='soon-title'>
        <div className='section__head'>
          <h2 id='soon-title' className='display-title'>Ближайшие</h2>
          <div className='pills' role='group' aria-label='Формат'>
            {FORMAT_FILTERS.map(([v, l]) => (
              <button key={v} type='button' className={format === v ? 'is-active' : ''} aria-pressed={format === v} onClick={() => setFormat(v)}>{l}</button>
            ))}
          </div>
        </div>
        {soon.error
          ? <ErrorState message={soon.error} onRetry={soon.reload} />
          : (
              <div className='ev-grid'>
                {soon.loading && !soon.data && Array.from({ length: 3 }, (_, i) => <EventRowSkeleton key={i} />)}
                {soon.data?.data.map((e) => <EventRow key={e.id} event={e} />)}
              </div>
            )}
        {soon.data?.data.length === 0 && <p className='muted'>Подходящих мероприятий пока нет.</p>}
      </section>

      <section className='home-bottom'>
        <TicketBlock nearest={nearest} />
        <ol className='steps'>
          {STEPS.map(([title, text], i) => (
            <li key={title}><span className='steps__n'>{i + 1}</span><span><b>{title}</b><span className='muted'>{text}</span></span></li>
          ))}
        </ol>
      </section>
    </div>
  )
}

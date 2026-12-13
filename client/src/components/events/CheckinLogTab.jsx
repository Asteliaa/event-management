import { useEffect, useRef } from 'react'
import { ScanLine } from 'lucide-react'
import { eventsApi } from '../../api/index.js'
import { useFetch } from '../../hooks/useFetch.js'
import { useSocket } from '../../context/SocketContext.jsx'
import { EmptyState, ErrorState, Spinner } from '../ui/index.jsx'
import { formatEventMoment, plural } from '../../utils/format.js'

const REASON_LABELS = {
  INVALID_SIGNATURE: 'Подпись не совпала',
  EXPIRED: 'Срок билета истек',
  CANCELLED: 'Регистрация или мероприятие отменены',
  WRONG_EVENT: 'Билет другого мероприятия',
  OUT_OF_WINDOW: 'Вне времени отметки',
  NOT_FOUND: 'Регистрация не найдена',
}
const RESULT_LABELS = { admitted: 'Впущен', already: 'Повторная попытка', rejected: 'Отказ' }
const METHOD_LABELS = { camera: 'Камера', manual: 'Вручную' }
// Задержка перед повторной загрузкой: запись в журнал выполняется сразу после ответа сканеру
const REFRESH_DELAY_MS = 600

// Приход по 10-минутным интервалам: одна серия, подписи времени в поясе мероприятия
function Chart ({ intervals, timezone, step }) {
  const max = Math.max(1, ...intervals.map((i) => i.count))
  const label = (i) => formatEventMoment(i.start, timezone, { zone: false })
  const ticks = [...new Set([0, Math.floor((intervals.length - 1) / 2), intervals.length - 1])].map((idx) => intervals[idx])
  const total = intervals.reduce((s, i) => s + i.count, 0)
  return (
    <figure className='checkin-chart'>
      <figcaption className='muted small'>Приход по {step} минут, впущено {total}</figcaption>
      <div className='checkin-chart__plot' role='img' aria-label={`График прихода: ${intervals.map((i) => `${label(i)} – ${i.count}`).join(', ')}`}>
        {intervals.map((i) => (
          <span key={i.start} className='checkin-chart__col' title={`${label(i)}: ${i.count}`}>
            <span className='checkin-chart__bar' style={{ height: `${(i.count / max) * 100}%` }} />
          </span>
        ))}
      </div>
      <div className='checkin-chart__axis' aria-hidden='true'>
        {ticks.map((i) => <span key={i.start}>{label(i)}</span>)}
      </div>
    </figure>
  )
}

// Вкладка «Вход» в статистике мероприятия: журнал сканов из MongoDB
export default function CheckinLogTab ({ eventId }) {
  const { data, loading, error, reload } = useFetch(() => eventsApi.checkInStats(eventId), [eventId])
  const { socket } = useSocket() ?? {}
  const timer = useRef(null)

  // новая отметка без перезагрузки страницы
  useEffect(() => {
    if (!socket) return undefined
    const onNew = (p) => {
      if (String(p.eventId) !== String(eventId)) return
      clearTimeout(timer.current)
      timer.current = setTimeout(reload, REFRESH_DELAY_MS)
    }
    socket.on('checkin:new', onNew)
    return () => {
      socket.off('checkin:new', onNew)
      clearTimeout(timer.current)
    }
  }, [socket, eventId, reload])

  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return loading ? <Spinner /> : null
  const { totals, reasons, intervals, recent, event, intervalMinutes } = data
  if (totals.total === 0) {
    return <EmptyState icon={ScanLine} title='Сканов пока не было' text='Здесь появится история отметок, когда начнется вход.' />
  }
  return (
    <div className='checkin-log'>
      {error && <p className='notice notice--danger' role='alert'>{error}</p>}
      <dl className='checkin-counters'>
        <div><dt className='muted'>Впущено</dt><dd>{totals.admitted}</dd></div>
        <div><dt className='muted'>Повторные попытки</dt><dd>{totals.already}</dd></div>
        <div><dt className='muted'>Отказы</dt><dd>{totals.rejected}</dd></div>
      </dl>
      {reasons.length > 0 && (
        <ul className='checkin-reasons'>
          {reasons.map((r) => <li key={r.reason}>{REASON_LABELS[r.reason] ?? r.reason}: <b>{r.count}</b> {plural(r.count, ['раз', 'раза', 'раз'])}</li>)}
        </ul>
      )}
      {intervals.length > 0 && <Chart intervals={intervals} timezone={event.timezone} step={intervalMinutes} />}
      <h3 className='checkin-log__title'>Последние сканы</h3>
      <ol className='checkin-recent'>
        {recent.map((s, idx) => (
          <li key={`${s.at}-${idx}`} className={`checkin-recent__row checkin-recent__row--${s.result}`}>
            <time dateTime={s.at}>{formatEventMoment(s.at, event.timezone, { date: 'short', zone: false })}</time>
            <span>
              <b>{RESULT_LABELS[s.result]}</b>
              {s.reason && <> · {REASON_LABELS[s.reason] ?? s.reason}</>}
              {s.participant && <> · {s.participant.name}</>}
            </span>
            <small className='muted'>{METHOD_LABELS[s.method]}</small>
          </li>
        ))}
      </ol>
    </div>
  )
}

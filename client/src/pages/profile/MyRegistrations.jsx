import { useState } from 'react'
import { Link } from 'react-router'
import { CalendarDays } from 'lucide-react'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { useFetch } from '../../hooks/useFetch.js'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { authApi, eventsApi, registrationsApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { DateBlock } from '../../components/events/EventCard.jsx'
import { EmptyState, ErrorState, Spinner } from '../../components/ui/index.jsx'
import AnswersModal from '../../components/events/AnswersModal.jsx'
import { answerLine } from '../../utils/answers.js'
import { ATTENDED_LABEL, STATUS_LABELS, TYPE_LABELS, formatEventMoment, formatShort, placeOf, timeUntil } from '../../utils/format.js'

// Мои ответы на вопросы формы и их правка: только активная регистрация опубликованного мероприятия
// до начала (закрытие приема регистраций не мешает). Место и напоминания при правке не меняются
function MyAnswers ({ registration: r, onSaved }) {
  const { notify } = useNotifications()
  const [form, setForm] = useState(null)
  const [loading, setLoading] = useState(false)
  // фаза вычисляется сервером: upcoming – до начала
  const editable = r.status === 'registered' && r.event.status === 'published' && r.event.phase === 'upcoming' &&
    r.questionsCount > 0
  if (!r.answers?.length && !editable) return null

  async function open () {
    setLoading(true)
    try {
      setForm(await eventsApi.questions(r.event.id))
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    } finally {
      setLoading(false)
    }
  }

  async function save (body) {
    await registrationsApi.updateAnswers(r.id, body)
    setForm(null)
    notify('Ответы сохранены', 'success')
    onSaved()
  }

  return (
    <details className='timeline__answers'>
      <summary>Мои ответы{r.answers?.length ? ` (${r.answers.length})` : ''}</summary>
      {r.answers?.length ? <ul>{r.answers.map((a) => <li key={a.question.id}>{answerLine(a)}</li>)}</ul> : <p className='muted small'>Ответов пока нет.</p>}
      {editable && (
        <button type='button' className='btn btn--soft btn--sm' onClick={open} disabled={loading}>
          {loading ? 'Загрузка…' : 'Изменить ответы'}
        </button>
      )}
      {form && (
        <AnswersModal
          title='Мои ответы'
          form={form}
          initialAnswers={r.answers.filter((a) => !a.question.hidden)}
          submitLabel='Сохранить ответы'
          onSubmit={save}
          onFormChanged={onSaved}
          onClose={() => setForm(null)}
        />
      )}
    </details>
  )
}

export default function MyRegistrations () {
  useDocumentTitle('Мои регистрации')
  const [when, setWhen] = useState('upcoming')
  // «Отмененные» – история отмен (повторная запись создает новую регистрацию, старая остается здесь)
  const params = when === 'cancelled' ? { when: 'all', status: 'cancelled' } : { when }
  const { data, loading, error, reload } = useFetch(() => authApi.myRegistrations(params), [when])

  return (
    <section>
      <div className='segmented'>
        {[['upcoming', 'Предстоящие'], ['past', 'Прошедшие'], ['all', 'Все'], ['cancelled', 'Отмененные']].map(([v, l]) => (
          <button key={v} type='button' className={when === v ? 'is-active' : ''} onClick={() => setWhen(v)}>{l}</button>
        ))}
      </div>
      {loading && !data && <Spinner />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {data?.length === 0 && (
        <EmptyState icon={CalendarDays} title='Регистраций нет' text='Выберите интересное мероприятие в каталоге.'>
          <Link to='/events' className='btn btn--primary'>Перейти в каталог</Link>
        </EmptyState>
      )}
      <div className='timeline'>
        {data?.map((r) => (
          <div key={r.id} className='timeline__entry'>
            <Link to={`/events/${r.event.id}`} className='timeline__item'>
              <DateBlock date={r.event.startsAt} tz={r.event.timezone} size='sm' />
              <div className='timeline__body'>
                <h2>{r.event.title}</h2>
                <p className='muted'>{TYPE_LABELS[r.event.type]}, {formatEventMoment(r.event.startsAt, r.event.timezone)}, {placeOf(r.event)}</p>
              </div>
              <div className='timeline__side'>
                {r.attended
                  ? <span className='chip chip--status-attended'>{ATTENDED_LABEL}</span>
                  : <span className={`chip chip--status-${r.status}`}>{STATUS_LABELS[r.status]}</span>}
                <small className='muted'>{r.status === 'cancelled' && r.cancelledAt ? `отменена ${formatShort(r.cancelledAt)}${r.cancelReason ? `: ${r.cancelReason}` : ''}` : timeUntil(r.event.startsAt)}</small>
              </div>
            </Link>
            {r.status !== 'cancelled' && r.event.status === 'published' && r.event.phase !== 'finished' && (
              <p><Link to={`/tickets/${r.id}`} className='btn btn--soft btn--sm'>Мой билет</Link></p>
            )}
            <MyAnswers registration={r} onSaved={reload} />
          </div>
        ))}
      </div>
    </section>
  )
}

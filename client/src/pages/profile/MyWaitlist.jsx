import { useState } from 'react'
import { Link } from 'react-router'
import { Hourglass } from 'lucide-react'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { useFetch } from '../../hooks/useFetch.js'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { eventsApi, waitlistApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { DateBlock } from '../../components/events/EventCard.jsx'
import { EmptyState, ErrorState, Spinner } from '../../components/ui/index.jsx'
import AnswersModal from '../../components/events/AnswersModal.jsx'
import { answerLine } from '../../utils/answers.js'
import { TYPE_LABELS, formatEventMoment, formatShort, placeOf } from '../../utils/format.js'

const WAITLIST_STATUS = {
  waiting: 'В очереди',
  promoted: 'Место получено',
  left: 'Вы вышли',
  closed: 'Очередь закрыта',
}
const CLOSE_REASONS = {
  deadline: 'истек срок регистрации', started: 'мероприятие началось', event_cancelled: 'мероприятие отменено', account_deleted: 'аккаунт удален',
}

// Мои записи в листе ожидания (К2): ожидающие – с местом в очереди, правкой ответов и выходом; история – отдельно
export default function MyWaitlist () {
  useDocumentTitle('Лист ожидания')
  const { notify } = useNotifications()
  const [status, setStatus] = useState('waiting')
  const { data, loading, error, reload } = useFetch(() => waitlistApi.mine({ status }), [status])
  const [editing, setEditing] = useState(null) // { entry, form }

  async function openAnswers (entry) {
    try {
      setEditing({ entry, form: await eventsApi.questions(entry.event.id) })
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    }
  }

  async function leave (entry) {
    try {
      await waitlistApi.leave(entry.id)
      notify('Вы вышли из листа ожидания', 'info')
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    }
    reload()
  }

  return (
    <section>
      <div className='segmented'>
        {[['waiting', 'В очереди'], ['all', 'История']].map(([v, l]) => (
          <button key={v} type='button' className={status === v ? 'is-active' : ''} onClick={() => setStatus(v)}>{l}</button>
        ))}
      </div>
      {loading && !data && <Spinner />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {data?.length === 0 && (
        <EmptyState icon={Hourglass} title='Записей нет' text='Если на мероприятии нет мест, на его странице можно встать в лист ожидания.' />
      )}
      <div className='timeline'>
        {data?.map((w) => (
          <div key={w.id} className='timeline__entry'>
            <Link to={`/events/${w.event.id}`} className='timeline__item'>
              <DateBlock date={w.event.startsAt} tz={w.event.timezone} size='sm' />
              <div className='timeline__body'>
                <h2>{w.event.title}</h2>
                <p className='muted'>{TYPE_LABELS[w.event.type]}, {formatEventMoment(w.event.startsAt, w.event.timezone)}, {placeOf(w.event)}</p>
              </div>
              <div className='timeline__side'>
                <span className='chip'>{WAITLIST_STATUS[w.status]}</span>
                <small className='muted'>
                  {w.status === 'waiting'
                    ? (w.ahead === 0 ? 'вы первый' : `впереди: ${w.ahead}`)
                    : `${formatShort(w.endedAt)}${w.closeReason ? `: ${CLOSE_REASONS[w.closeReason]}` : ''}`}
                </small>
              </div>
            </Link>
            {w.status === 'waiting' && (
              <div className='timeline__answers'>
                {w.answers.length > 0 && <ul>{w.answers.map((a) => <li key={a.question.id}>{answerLine(a)}</li>)}</ul>}
                <div className='row'>
                  {w.questionsCount > 0 && <button type='button' className='btn btn--soft btn--sm' onClick={() => openAnswers(w)}>Изменить ответы</button>}
                  <button type='button' className='btn btn--ghost btn--sm' onClick={() => leave(w)}>Выйти из очереди</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      {editing && (
        <AnswersModal
          title='Мои ответы'
          form={editing.form}
          initialAnswers={editing.entry.answers.filter((a) => !a.question.hidden)}
          submitLabel='Сохранить ответы'
          onSubmit={async (body) => {
            await waitlistApi.updateAnswers(editing.entry.id, body)
            setEditing(null)
            notify('Ответы сохранены', 'success')
            reload()
          }}
          onFormChanged={reload}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Ban, CalendarPlus, Check, CircleCheck, Clock, Lock, Pencil, Ticket, XCircle } from 'lucide-react'
import { useFetch } from '../../hooks/useFetch.js'
import { eventsApi, registrationsApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { SeatsBar } from './EventCard.jsx'
import AnswersModal from './AnswersModal.jsx'
import WaitlistPanel from './WaitlistPanel.jsx'
import { ConfirmDialog } from '../ui/index.jsx'
import { track } from '../../analytics/plausible.js'
import { eventDayMonth, eventWeekdayTime, formatEventMoment, placeOf, timeUntil } from '../../utils/format.js'

export default function RegistrationPanel ({ event, onChange, onReload }) {
  const { isAuthenticated } = useAuth()
  const { notify } = useNotifications()
  const location = useLocation()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  // окно с вопросами формы: { form, notice }
  const [answering, setAnswering] = useState(null)
  const reg = event.myRegistration
  // вопросы формы и версия; для повторной записи – подстановка прежних ответов (prefill)
  const formFetch = useFetch((signal) => eventsApi.questions(event.id, signal), [event.id, isAuthenticated, Boolean(reg), Boolean(event.myWaitlist)])

  // одна регистрация – одно место; formVersion – версия формы, которую видел пользователь
  async function submitRegistration (body) {
    const { autoReminder, ...registration } = await eventsApi.register(event.id, body)
    setAnswering(null)
    onChange((e) => ({
      ...e,
      myRegistration: registration,
      seatsTaken: e.seatsTaken + 1,
      seatsLeft: e.capacity ? e.seatsLeft - 1 : null,
      myReminders: autoReminder ? [...e.myReminders.filter((r) => r.id !== autoReminder.id), autoReminder] : e.myReminders,
    }))
    track('Register', { eventId: event.id, waitlist: false })
    notify('Вы зарегистрированы. Мы напомним о начале.', 'success')
    // карточка запрашивается заново: участнику открывается ссылка подключения
    onReload()
  }

  // Без вопросов – запись в один клик, но версия формы все равно сверяется: если вопросы появились
  // после открытия страницы, сервер ответит FORM_CHANGED, и откроется форма
  async function register () {
    const form = formFetch.data
    if (form?.questions.length) {
      setAnswering({ form, notice: form.prefill?.length ? 'Подставлены ответы из прошлой регистрации. Проверьте их.' : null })
      return
    }
    setBusy(true)
    try {
      await submitRegistration({ formVersion: form?.formVersion ?? event.formVersion })
    } catch (err) {
      const error = err.response?.data?.error
      if (error?.code === 'FORM_CHANGED' && error.form) {
        setAnswering({ form: error.form, notice: 'Организатор добавил вопросы к регистрации. Ответьте на них и подтвердите запись.' })
        // актуальная форма сразу попадает в данные страницы; карточка мероприятия запрашивается заново
        formFetch.setData((d) => ({ ...d, ...error.form }))
        onReload()
      } else {
        notify(getErrorMessage(err), 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  async function cancel () {
    setBusy(true)
    try {
      await registrationsApi.cancel(reg.id)
      onChange((e) => ({
        ...e,
        myRegistration: null,
        seatsTaken: e.seatsTaken - 1,
        seatsLeft: e.capacity ? e.seatsLeft + 1 : null,
        myReminders: e.myReminders.filter((r) => r.status === 'sent'),
      }))
      notify('Регистрация отменена', 'info')
      onReload()
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  // Состояния: публикация (черновик / отменено), фаза (идет / завершено), доступность записи (закрыта / срок / мест нет)
  const deadlinePassed = event.registrationDeadline && new Date(event.registrationDeadline) <= new Date()
  let body
  if (event.status === 'draft') body = <p className='status status--draft'><Pencil size={20} /> Черновик: регистрация откроется после публикации</p>
  else if (event.status === 'cancelled') {
    body = (
      <>
        <p className='status status--danger'><XCircle size={20} /> Мероприятие отменено</p>
        {event.cancelReason && <p className='reason'><b>Причина:</b> {event.cancelReason}</p>}
      </>
    )
  } else if (event.phase === 'finished') {
    body = <p className='status status--draft'><Check size={20} /> Мероприятие завершено{reg && '. Спасибо за участие'}</p>
  } else if (event.phase === 'live') {
    body = (
      <>
        <p className='status status--wait'><Clock size={20} /> Идёт сейчас{reg ? '. Вы записаны' : '. Регистрация закрыта'}</p>
        {reg && <Link to={`/tickets/${reg.id}`} className='btn btn--primary btn--block btn--lg'><Ticket size={20} /> Открыть билет</Link>}
      </>
    )
  } else if (!isAuthenticated) {
    body = (
      <>
        <p className='muted small'>Войдите, чтобы зарегистрироваться и получать напоминания.</p>
        <div className='reg-cta'><Link to='/login' state={{ from: location }} className='btn btn--primary btn--block btn--lg'>Войти и записаться</Link></div>
      </>
    )
  } else if (reg) {
    body = (
      <>
        <p className='status status--ok'><CircleCheck size={20} /> Вы записаны</p>
        <Link to={`/tickets/${reg.id}`} className='btn btn--primary btn--block btn--lg'><Ticket size={20} /> Открыть билет</Link>
        {event.status === 'published' && event.startsAt && (
          <a className='btn btn--secondary btn--block' href={eventsApi.calendarUrl(event.id)} download><CalendarPlus size={20} /> Добавить в календарь</a>
        )}
        <button type='button' className='link-danger' onClick={() => setConfirm(true)} disabled={busy}>Отменить запись</button>
      </>
    )
  } else if (event.myWaitlist || event.waitlistOpen) {
    // лист ожидания (К2): свое место в очереди или постановка на заполненное мероприятие
    body = (
      <WaitlistPanel
        event={event}
        form={formFetch.data}
        onFormChanged={(form) => { formFetch.setData((d) => ({ ...d, ...form })); onReload() }}
        onReload={onReload}
      />
    )
  } else if (!event.registrationOpen) body = <p className='status status--draft'><Lock size={20} /> Регистрация закрыта организатором</p>
  else if (deadlinePassed) body = <p className='status status--draft'><Lock size={20} /> Срок регистрации истёк</p>
  else if (event.seatsLeft === 0) body = <p className='status status--danger'><Ban size={20} /> Все места заняты</p>
  else {
    body = (
      <>
        <p className='muted small'>
          Одна регистрация – одно место.
          {event.registrationDeadline && ` Регистрация до ${formatEventMoment(event.registrationDeadline, event.timezone, { date: 'long' })}.`}
        </p>
        {formFetch.data?.questions.length > 0 && <p className='muted small'>Перед записью организатор просит ответить на вопросы ({formFetch.data.questions.length}).</p>}
        <div className='reg-cta'>
          <button type='button' className='btn btn--primary btn--block btn--lg' onClick={register} disabled={busy || formFetch.loading}>
            {busy ? 'Записываем…' : 'Записаться'}
          </button>
        </div>
      </>
    )
  }

  return (
    <section className='card ticket' aria-label='Запись на мероприятие'>
      <div className='ticket__top'>
        {event.startsAt
          ? (
              <>
                <span className='display ticket__date'>{eventDayMonth(event.startsAt, event.timezone)}</span>
                <span className='ticket__when'>{eventWeekdayTime(event.startsAt, event.timezone)}</span>
              </>
            )
          : <span className='ticket__when'>Дата не назначена</span>}
        <span className='ticket__where'>{placeOf(event)}</span>
        {event.status !== 'cancelled' && event.phase === 'upcoming' && event.startsAt && <span className='muted small'>Начнётся {timeUntil(event.startsAt)}</span>}
        <SeatsBar event={event} />
      </div>
      <div className='ticket__stub'>{body}</div>
      {answering && (
        <AnswersModal
          title='Регистрация'
          form={answering.form}
          initialAnswers={answering.form.prefill}
          notice={answering.notice}
          submitLabel='Подтвердить регистрацию'
          onSubmit={submitRegistration}
          onFormChanged={(form) => { formFetch.setData((d) => ({ ...d, ...form })); onReload() }}
          onClose={() => setAnswering(null)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title='Отменить регистрацию?'
          text='Место освободится для других участников, напоминания будут отменены. Записаться снова можно, пока регистрация открыта и есть места.'
          confirmLabel='Отменить регистрацию'
          danger
          busy={busy}
          onConfirm={cancel}
          onCancel={() => setConfirm(false)}
        />
      )}
    </section>
  )
}

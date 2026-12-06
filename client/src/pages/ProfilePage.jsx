import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import ThemeSwitch from '../components/ui/ThemeSwitch.jsx'
import { BellRing, CalendarCheck, CalendarDays, Check, Heart, Hourglass, LogOut, Settings, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { useNotifications } from '../context/NotificationContext.jsx'
import { useFetch } from '../hooks/useFetch.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { authApi, eventsApi, registrationsApi, remindersApi, waitlistApi } from '../api/index.js'
import { getErrorMessage, getFieldErrors } from '../api/client.js'
import EventRow, { DateBlock } from '../components/events/EventCard.jsx'
import { EmptyState, ErrorState, Field, Modal, Spinner } from '../components/ui/index.jsx'
import AnswersModal from '../components/events/AnswersModal.jsx'
import { answerLine } from '../utils/answers.js'
import { ATTENDED_LABEL, STATUS_LABELS, TYPE_LABELS, formatDateTime, formatEventMoment, formatOffset, formatShort, placeOf, timeUntil } from '../utils/format.js'

const TABS = [
  { to: '/profile', label: 'Регистрации', icon: CalendarCheck, end: true },
  { to: '/profile/waitlist', label: 'Лист ожидания', icon: Hourglass },
  { to: '/profile/favorites', label: 'Избранное', icon: Heart },
  { to: '/profile/reminders', label: 'Напоминания', icon: BellRing },
  { to: '/profile/settings', label: 'Настройки', icon: Settings },
]

// Личный кабинет: вложенные маршруты /profile/* отображаются в <Outlet />
export default function ProfileLayout () {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return (
    <div className='container page'>
      <header className='page-hero profile-head'>
        <span className='avatar avatar--lg'>{user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div className='profile-head__text'>
          <h1>{user.name}</h1>
          <p>{[user.email, user.city, user.role === 'admin' && 'администратор', user.role === 'organizer' && 'организатор'].filter(Boolean).join(', ')}</p>
        </div>
        <button type='button' className='btn btn--white' onClick={() => { logout(); navigate('/') }}><LogOut size={20} /> Выйти</button>
      </header>
      <nav className='tabs' aria-label='Разделы кабинета'>
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className='tabs__link'><Icon size={16} /> {label}</NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}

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

export function MyRegistrations () {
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
export function MyWaitlist () {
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

export function MyFavorites () {
  useDocumentTitle('Избранное')
  const { data, loading, error, reload } = useFetch(() => authApi.favorites(), [])
  if (loading && !data) return <Spinner />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data.length) return <EmptyState icon={Heart} title='В избранном пусто' text='Нажмите «В избранное» на странице мероприятия.' />
  return <div className='agenda'>{data.map((e) => <EventRow key={e.id} event={e} />)}</div>
}

export function MyReminders () {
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

export function ProfileSettings () {
  useDocumentTitle('Настройки')
  const { user, updateUser, updateToken } = useAuth()
  const { notify } = useNotifications()
  const [profile, setProfile] = useState({ name: user.name, city: user.city || '' })
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState('')
  // письма-напоминания: сохраняется сразу при переключении
  const [emailReminders, setEmailReminders] = useState(user.emailReminders !== false)

  async function toggleEmailReminders (e) {
    const next = e.target.checked
    setEmailReminders(next)
    try {
      updateUser(await authApi.updateProfile({ emailReminders: next }))
      notify(next ? 'Напоминания будут приходить на email' : 'Письма-напоминания отключены', 'success')
    } catch (err) {
      setEmailReminders(!next)
      notify(getErrorMessage(err), 'error')
    }
  }

  async function saveProfile (e) {
    e.preventDefault()
    setBusy('profile')
    setErrors({})
    try {
      updateUser(await authApi.updateProfile(profile))
      notify('Профиль сохранен', 'success')
    } catch (err) {
      setErrors(getFieldErrors(err))
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy('')
    }
  }

  async function savePassword (e) {
    e.preventDefault()
    setBusy('password')
    setErrors({})
    try {
      const { token } = await authApi.changePassword(passwords)
      updateToken(token)
      setPasswords({ currentPassword: '', newPassword: '' })
      notify('Пароль изменен, другие сеансы завершены', 'success')
    } catch (err) {
      setErrors(getFieldErrors(err))
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className='grid grid--2'>
      <section className='card panel'>
        <h2 className='panel__title'>Оформление</h2>
        <p className='muted'>По умолчанию тема совпадает с системной. QR-код всегда показывается на белой подложке.</p>
        <ThemeSwitch />
      </section>
      <form className='card panel form' onSubmit={saveProfile}>
        <h2 className='panel__title'>Профиль</h2>
        <Field label='Имя' error={errors.name}>
          <input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
        </Field>
        <Field label='Город' error={errors.city}>
          <input value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} placeholder='Минск' />
        </Field>
        <Field label='Email' hint='Email изменить нельзя'><input value={user.email} disabled /></Field>
        <div className='panel__footer'>
          <button type='submit' className='btn btn--primary' disabled={busy === 'profile'}>Сохранить</button>
        </div>
      </form>
      <section className='card panel form'>
        <h2 className='panel__title'>Напоминания</h2>
        <label className='checkbox'>
          <input type='checkbox' checked={emailReminders} onChange={toggleEmailReminders} /> Присылать напоминания на email
        </label>
        <p className='muted small'>Напоминания в приложении приходят всегда. Письмо содержит название, время и ссылку на мероприятие.</p>
      </section>
      <form className='card panel form' onSubmit={savePassword}>
        <h2 className='panel__title'>Смена пароля</h2>
        <Field label='Текущий пароль' error={errors.currentPassword}>
          <input
            type='password' value={passwords.currentPassword} autoComplete='current-password'
            onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
          />
        </Field>
        <Field label='Новый пароль' error={errors.newPassword} hint='Не короче 8 символов, буква и цифра'>
          <input
            type='password' value={passwords.newPassword} autoComplete='new-password'
            onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
          />
        </Field>
        <div className='panel__footer'>
          <button type='submit' className='btn btn--primary' disabled={busy === 'password' || !passwords.currentPassword || !passwords.newPassword}>
            Изменить пароль
          </button>
        </div>
      </form>
      <AccountActions />
    </div>
  )
}

// Деактивация и удаление – разные действия, оба подтверждаются паролем
const ACCOUNT_ACTIONS = {
  deactivate: {
    title: 'Деактивировать аккаунт',
    confirm: 'Деактивировать',
    text: 'Вы выйдете со всех устройств, вход и уведомления будут приостановлены. Данные и регистрации сохранятся, ' +
      'напоминания не будут приходить, пока аккаунт деактивирован. ' +
      'Внимание: деактивация обратима – любой вход с вашим паролем сразу восстановит аккаунт. ' +
      'Если хотите удалить данные навсегда, выберите «Удалить аккаунт».',
  },
  delete: {
    title: 'Удалить аккаунт',
    confirm: 'Удалить навсегда',
    text: 'Действие необратимо. Имя, email и город будут удалены, тексты ваших сообщений в чатах заменены, ' +
      'комментарии к регистрациям очищены, уведомления и избранное удалены. Регистрации на будущие мероприятия ' +
      'отменятся, а прошедшие останутся в статистике организаторов без ваших данных.',
  },
}

function AccountActions () {
  const { logout } = useAuth()
  const { notify } = useNotifications()
  const navigate = useNavigate()
  const [action, setAction] = useState(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const close = () => {
    setAction(null)
    setPassword('')
    setError('')
  }

  async function submit (e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (action === 'delete') await authApi.deleteAccount(password)
      else await authApi.deactivate(password)
      logout()
      notify(action === 'delete' ? 'Аккаунт удален' : 'Аккаунт деактивирован', 'success')
      navigate('/')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const current = action && ACCOUNT_ACTIONS[action]
  return (
    <section className='card panel'>
      <h2 className='panel__title'>Аккаунт</h2>
      <p className='muted'>Деактивация обратима: следующий вход с паролем восстановит аккаунт. Удаление необратимо.</p>
      <div className='panel__footer'>
        <button type='button' className='btn btn--ghost' onClick={() => setAction('deactivate')}>Деактивировать</button>
        <button type='button' className='btn btn--danger' onClick={() => setAction('delete')}>Удалить аккаунт</button>
      </div>
      {current && (
        <Modal title={current.title} onClose={close}>
          <form className='form' onSubmit={submit}>
            <p>{current.text}</p>
            <Field label='Пароль для подтверждения' error={error}>
              <input
                type='password' value={password} autoComplete='current-password' autoFocus
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <div className='panel__footer'>
              <button type='button' className='btn btn--ghost' onClick={close}>Отмена</button>
              <button type='submit' className={`btn ${action === 'delete' ? 'btn--danger' : 'btn--primary'}`} disabled={busy || !password}>
                {busy ? 'Подождите…' : current.confirm}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}

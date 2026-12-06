import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Save, Send } from 'lucide-react'
import { useFetch } from '../../hooks/useFetch.js'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { categoriesApi, eventsApi } from '../../api/index.js'
import { getErrorMessage, getFieldErrors } from '../../api/client.js'
import { useNotifications } from '../../context/NotificationContext.jsx'
import EventRow from '../../components/events/EventCard.jsx'
import QuestionsEditor from '../../components/events/QuestionsEditor.jsx'
import { Field, Spinner } from '../../components/ui/index.jsx'
import { DEFAULT_TIME_ZONE, EVENT_STATUS_LABELS, TYPE_LABELS, browserTimeZone, fromZonedInput, toZonedInput, zonedInputIssue } from '../../utils/format.js'

// Список IANA-поясов браузера (если недоступен – только пояс пользователя и UTC)
// Пояс пользователя всегда есть в списке, иначе select показал бы первый пункт вместо него
const TIME_ZONES = (() => {
  const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [DEFAULT_TIME_ZONE, 'UTC']
  const own = browserTimeZone()
  return list.includes(own) ? list : [own, ...list]
})()

const EMPTY = {
  title: '',
  description: '',
  type: 'conference',
  category: '',
  timezone: browserTimeZone(),
  startsAt: '',
  endsAt: '',
  registrationOpen: true,
  registrationDeadline: '',
  capacity: '',
  coverUrl: '',
  city: '',
  venue: '',
  online: false,
  url: '',
  tags: '',
}

// Даты в форме – «настенное» время по поясу мероприятия
const toForm = (e) => ({
  title: e.title,
  description: e.description || '',
  type: e.type,
  category: e.category?.id || '',
  timezone: e.timezone,
  startsAt: toZonedInput(e.startsAt, e.timezone),
  endsAt: toZonedInput(e.endsAt, e.timezone),
  registrationOpen: e.registrationOpen !== false,
  registrationDeadline: toZonedInput(e.registrationDeadline, e.timezone),
  capacity: e.capacity ?? '',
  coverUrl: e.coverUrl || '',
  city: e.location?.city || '',
  venue: e.location?.venue || '',
  online: Boolean(e.location?.online),
  url: e.location?.url || '',
  tags: (e.tags || []).join(', '),
})

// Данные формы → тело запроса API (пустые строки → null, время по поясу мероприятия → ISO)
const toBody = (f) => ({
  title: f.title,
  description: f.description,
  type: f.type,
  timezone: f.timezone,
  category: f.category || null,
  startsAt: fromZonedInput(f.startsAt, f.timezone),
  endsAt: fromZonedInput(f.endsAt, f.timezone),
  registrationOpen: f.registrationOpen,
  registrationDeadline: fromZonedInput(f.registrationDeadline, f.timezone),
  capacity: f.capacity === '' ? null : Number(f.capacity),
  coverUrl: f.coverUrl,
  location: { city: f.city, venue: f.venue, online: f.online, url: f.url },
  tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
})

export default function EventFormPage () {
  const { id } = useParams()
  const isEdit = Boolean(id)
  useDocumentTitle(isEdit ? 'Редактирование' : 'Новое мероприятие')
  const navigate = useNavigate()
  const { notify } = useNotifications()
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const { data: categories } = useFetch(() => categoriesApi.list(), [])
  const existing = useFetch((signal) => (isEdit ? eventsApi.get(id, signal) : Promise.resolve(null)), [id])

  // форма заполняется данными мероприятия, когда они загрузились (корректировка состояния во время отрисовки)
  const [loadedFrom, setLoadedFrom] = useState(null)
  if (existing.data && existing.data !== loadedFrom) {
    setLoadedFrom(existing.data)
    setForm(toForm(existing.data))
  }

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  // Новое мероприятие: «Сохранить черновик» или «Опубликовать» (требования публикации проверяет сервер).
  // У существующего состояние меняется действиями на странице мероприятия и в списке
  async function handleSubmit (e, publish = false) {
    e.preventDefault()
    // несуществующее местное время (перевод часов вперед) не сохраняется – см. zonedInputIssue
    const zoneErrors = Object.fromEntries(['startsAt', 'endsAt', 'registrationDeadline']
      .map((k) => [k, zonedInputIssue(form[k], form.timezone).error]).filter(([, v]) => v))
    if (Object.keys(zoneErrors).length) {
      setErrors(zoneErrors)
      notify('Проверьте время: в этот день в выбранном поясе переводятся часы', 'error')
      return
    }
    setBusy(true)
    setErrors({})
    try {
      const body = toBody(form)
      if (isEdit) {
        // отправляются только измененные поля: форма хранит время с точностью до минуты, и повторная
        // отправка неизмененного начала не должна считаться переносом
        const initial = toBody(toForm(existing.data))
        const changes = Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(initial[k])))
        if (!Object.keys(changes).length) {
          notify('Изменений нет', 'info')
          navigate(`/events/${id}`)
          return
        }
        const saved = await eventsApi.update(id, changes)
        notify('Изменения сохранены', 'success')
        navigate(`/events/${saved.id}`)
        return
      }
      const saved = await eventsApi.create({ ...body, status: publish ? 'published' : 'draft' })
      notify(publish ? 'Мероприятие опубликовано' : 'Черновик сохранен', 'success')
      navigate(`/events/${saved.id}`)
    } catch (err) {
      const fieldErrors = getFieldErrors(err)
      setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k.replace('location.', ''), v])))
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (isEdit && existing.loading) return <Spinner />

  // После начала опубликованного мероприятия часть полей зафиксирована (то же проверяет сервер):
  // идет – нельзя менять начало, пояс, вместимость, регистрацию и формат, окончание – только продлить;
  // завершено – можно исправить только описание
  const phase = existing.data?.status === 'published' ? existing.data.phase : null
  // лист ожидания (К2): при сохранении освободившиеся места сразу займут ожидающие по порядку
  const waiting = existing.data?.waitlistCount || 0
  const before = existing.data
  const moreSeats = before && (form.capacity === '' ? before.capacity !== null : Number(form.capacity) > (before.capacity ?? Infinity))
  const reopened = before && !before.registrationOpen && form.registrationOpen
  let waitlistNotice = null
  if (waiting > 0 && (moreSeats || reopened)) {
    waitlistNotice = `В листе ожидания ${waiting}. После сохранения свободные места автоматически займут ожидающие по порядку очереди` +
      (form.registrationOpen ? '.' : ', когда прием регистраций будет открыт.')
  } else if (waiting > 0 && before.registrationOpen && !form.registrationOpen) {
    waitlistNotice = `В листе ожидания ${waiting}. Закрытие приема – пауза: очередь сохранится, но места не будут раздаваться до открытия.`
  }
  const live = phase === 'live'
  const finished = phase === 'finished'
  const locked = live || finished
  const zoneHint = (key) => zonedInputIssue(form[key], form.timezone)

  const preview = {
    ...toBody(form),
    id: 'preview',
    startsAt: toBody(form).startsAt || new Date().toISOString(),
    category: categories?.find((c) => c.id === form.category),
  }

  return (
    <div className='stack'>
      <form className='stack' onSubmit={handleSubmit} noValidate>
        <div className='page__head page__head--row'>
          <h1>
            {isEdit ? 'Редактирование мероприятия' : 'Новое мероприятие'}
            {isEdit && existing.data && <small className='muted'> {EVENT_STATUS_LABELS[existing.data.status]}</small>}
          </h1>
          <div className='toolbar'>
            {isEdit
              ? (
                  <button type='submit' className='btn btn--primary' disabled={busy}><Save size={16} /> {busy ? 'Сохранение…' : 'Сохранить'}</button>
                )
              : (
                  <>
                    <button type='submit' className='btn btn--soft' disabled={busy}><Save size={16} /> Сохранить черновик</button>
                    <button type='button' className='btn btn--primary' disabled={busy} onClick={(e) => handleSubmit(e, true)}><Send size={16} /> Опубликовать</button>
                  </>
                )}
          </div>
        </div>
        {isEdit && existing.data?.status === 'published' && phase === 'upcoming' && (
          <p className='notice'>Изменение начала или окончания – перенос: участники получат уведомление, напоминания пересчитаются.</p>
        )}
        {live && (
          <p className='notice'>Мероприятие идет: начало, часовой пояс, вместимость, регистрацию и формат изменить нельзя. Окончание можно продлить, место и ссылку – исправить; участники получат уведомление.</p>
        )}
        {finished && <p className='notice'>Мероприятие завершено: можно исправить только описание.</p>}

        <div className='form-layout'>
          <div className='card panel form'>
            <h2 className='form__section-title'>Основное</h2>
            <Field label='Название *' error={errors.title}><input value={form.title} onChange={set('title')} required disabled={finished} /></Field>
            <Field label='Описание' error={errors.description}><textarea rows={6} value={form.description} onChange={set('description')} /></Field>
            <div className='form__row'>
              <Field label='Формат *' error={errors.type}>
                <select value={form.type} onChange={set('type')} disabled={locked}>
                  {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label='Категория' error={errors.category}>
                <select value={form.category} onChange={set('category')} disabled={finished}>
                  <option value=''>Без категории</option>
                  {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            </div>
            <div className='form__section'>
              <h2 className='form__section-title'>Дата и участники</h2>
              <Field label='Часовой пояс мероприятия *' error={errors.timezone} hint='Время ниже указывается по этому поясу'>
                <select value={form.timezone} onChange={set('timezone')} disabled={locked}>
                  {TIME_ZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              </Field>
              <div className='form__row'>
                <Field label='Начало' error={errors.startsAt || zoneHint('startsAt').error} hint={zoneHint('startsAt').hint || 'Обязательно для публикации'}>
                  <input type='datetime-local' value={form.startsAt} onChange={set('startsAt')} disabled={locked} />
                </Field>
                <Field label='Окончание' error={errors.endsAt || zoneHint('endsAt').error} hint={zoneHint('endsAt').hint || (live ? 'Можно только продлить' : 'Обязательно для публикации')}>
                  <input type='datetime-local' value={form.endsAt} onChange={set('endsAt')} disabled={finished} />
                </Field>
              </div>
              <div className='form__row'>
                <Field label='Вместимость' error={errors.capacity} hint='Пусто – без ограничений'>
                  <input type='number' min='1' value={form.capacity} onChange={set('capacity')} disabled={locked} />
                </Field>
                <Field label='Регистрация до' error={errors.registrationDeadline || zoneHint('registrationDeadline').error} hint={zoneHint('registrationDeadline').hint || 'Пусто – до начала'}>
                  <input type='datetime-local' value={form.registrationDeadline} onChange={set('registrationDeadline')} disabled={locked} />
                </Field>
              </div>
              <label className='checkbox'><input type='checkbox' checked={form.registrationOpen} onChange={set('registrationOpen')} disabled={locked} /> Регистрация открыта</label>
              {waitlistNotice && <p className='notice small'>{waitlistNotice}</p>}
            </div>
            <div className='form__section'>
              <h2 className='form__section-title'>Место проведения</h2>
              <label className='checkbox'><input type='checkbox' checked={form.online} onChange={set('online')} disabled={locked} /> Онлайн-мероприятие</label>
              {form.online
                ? (
                    <Field label='Ссылка подключения' error={errors.url} hint='Видят только записавшиеся участники, организатор и администратор'>
                      <input value={form.url} onChange={set('url')} placeholder='https://' disabled={finished} />
                    </Field>
                  )
                : (
                    <div className='form__row'>
                      <Field label='Город' error={errors.city}><input value={form.city} onChange={set('city')} disabled={finished} /></Field>
                      <Field label='Место проведения' error={errors.venue}><input value={form.venue} onChange={set('venue')} disabled={finished} /></Field>
                    </div>
                  )}
            </div>
            <div className='form__section'>
              <h2 className='form__section-title'>Дополнительно</h2>
              <Field label='Теги' hint='Через запятую: react, frontend' error={errors.tags}><input value={form.tags} onChange={set('tags')} disabled={finished} /></Field>
              <Field label='Обложка (ссылка на изображение)' hint='Необязательно' error={errors.coverUrl}>
                <input value={form.coverUrl} onChange={set('coverUrl')} placeholder='https://' disabled={finished} />
              </Field>
            </div>
          </div>
          <aside className='form-preview'>
            <p className='muted small'>Предпросмотр в каталоге</p>
            <div className='agenda'><EventRow preview event={{ ...preview, title: form.title || 'Название мероприятия', seatsTaken: 0, seatsLeft: preview.capacity }} /></div>
          </aside>
        </div>
      </form>
      {/* вопросы формы сохраняются отдельно от полей мероприятия – после первого сохранения черновика */}
      {isEdit && existing.data
        ? <QuestionsEditor event={existing.data} />
        : <p className='muted small'>Вопросы регистрации можно добавить после сохранения черновика.</p>}
    </div>
  )
}

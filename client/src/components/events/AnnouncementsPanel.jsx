import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { ExternalLink, Megaphone, Pencil, Plus, Trash2, X } from 'lucide-react'
import { announcementsApi } from '../../api/index.js'
import { getErrorMessage, getFieldErrors } from '../../api/client.js'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { useSocket } from '../../context/SocketContext.jsx'
import { useFetch } from '../../hooks/useFetch.js'
import { ConfirmDialog, Field, Modal, Spinner } from '../ui/index.jsx'
import { formatDateTime } from '../../utils/format.js'
import {
  AUDIENCE_LABELS, KIND_LABELS, LIMITS, anchorFromHash, anchorId, canWrite, draftOf, emptyDraft, toBody, validateDraft,
} from '../../utils/announcements.js'
import { safeHref } from '../../utils/safeHref.js'

// Объявления мероприятия (К3): лента для участников (ожидающим – только объявления для листа ожидания),
// публикация, правка и удаление – организатору и администратору. Содержимое хранится только в состоянии
// страницы: после удаления или события announcement:changed список запрашивается заново
export default function AnnouncementsPanel ({ event }) {
  const { notify } = useNotifications()
  const { socket } = useSocket()
  const location = useLocation()
  const [editing, setEditing] = useState(null)       // { id?, draft }
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)
  const { canManage } = event
  const writable = canManage && canWrite(event)
  const accessKey = `${event.myRegistration?.id || ''}:${event.myWaitlist?.id || ''}:${event.status}`

  // нет доступа (403) – null: панель не показывается
  const { data: items, loading, error: loadError, reload: load, setData: setItems } = useFetch(
    (signal) => announcementsApi.list(event.id, signal).catch((err) => {
      if (err.response?.status === 403) return null
      throw err
    }),
    [event.id, accessKey]
  )

  // изменение объявлений – событие без содержимого: перечитываем список
  useEffect(() => {
    if (!socket) return undefined
    const onChanged = ({ eventId }) => String(eventId) === String(event.id) && load()
    socket.on('announcement:changed', onChanged)
    return () => socket.off('announcement:changed', onChanged)
  }, [socket, event.id, load])

  // переход из уведомления (#announcement-<id>): если объявления нет в списке – выяснить, удалено ли оно
  const wanted = anchorFromHash(location.hash)
  const present = Boolean(wanted && items?.some((a) => a.id === wanted))
  const missing = Boolean(wanted && !loading && !present)
  const { data: target } = useFetch(
    (signal) => (missing
      ? announcementsApi.get(wanted, signal).then(() => 'visible', (err) => (err.response?.status === 410 ? 'deleted' : 'unavailable'))
      : Promise.resolve(null)),
    [wanted, missing]
  )
  useEffect(() => {
    if (present) document.getElementById(anchorId(wanted))?.scrollIntoView({ block: 'center' })
  }, [present, wanted])

  async function save (draft) {
    const body = toBody(draft, { editing: Boolean(editing.id) })
    if (editing.id) await announcementsApi.update(editing.id, body)
    else await announcementsApi.create(event.id, body)
    setEditing(null)
    notify(editing.id ? 'Объявление изменено' : 'Объявление опубликовано', 'success')
    load()
  }

  async function confirmRemove () {
    setBusy(true)
    try {
      await announcementsApi.remove(removing.id)
      // содержимое сразу убирается из состояния страницы
      setItems((list) => (list || []).filter((a) => a.id !== removing.id))
      notify('Объявление удалено', 'info')
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
      setRemoving(null)
      load()
    }
  }

  if (loading && !items) return <section className='card panel'><Spinner label='Загрузка объявлений…' /></section>
  // нет доступа к списку: показывается только отметка об объявлении из уведомления (например, «удалено»)
  if (!items && !loadError && !target) return null
  const list = items || []
  if (!list.length && !canManage && (!target || target === 'visible') && !loadError) return null

  return (
    <section className='card panel announcements' aria-labelledby='announcements-title'>
      <div className='announcements__head'>
        <h2 id='announcements-title'><Megaphone size={20} /> Объявления</h2>
        {writable && (
          <button type='button' className='btn btn--primary btn--sm' onClick={() => setEditing({ draft: emptyDraft() })}>
            <Plus size={16} /> Новое объявление
          </button>
        )}
      </div>
      {canManage && !writable && (
        <p className='muted small'>Публикация закрыта: мероприятие не опубликовано, отменено или прошло больше {LIMITS.windowDays} дней после окончания.</p>
      )}
      {target === 'deleted' && <p className='notice'>Объявление удалено.</p>}
      {target === 'unavailable' && <p className='notice'>Объявление недоступно.</p>}
      {loadError && <p className='notice notice--danger'>{loadError}</p>}
      {!list.length && canManage && !loadError && <p className='muted small'>Объявлений пока нет. Участники получат уведомление о каждом новом.</p>}
      {list.map((a) => (
        <article key={a.id} id={anchorId(a.id)} className={`announcement ${a.id === wanted ? 'is-target' : ''}`}>
          <p className='announcement__meta'>
            <span className={`flag ${a.kind === 'materials' ? 'flag--accent' : ''}`}>{KIND_LABELS[a.kind]}</span>
            {canManage && <span className='muted small'>{AUDIENCE_LABELS[a.audience]}</span>}
            <time className='muted small' dateTime={a.createdAt}>{formatDateTime(a.createdAt)}</time>
            {a.editedAt && <span className='muted small'>изменено</span>}
          </p>
          <h3 className='announcement__title'>{a.title}</h3>
          <p className='announcement__body'>{a.body}</p>
          {a.links.length > 0 && (
            <ul className='announcement__links'>
              {a.links.map((l) => {
                const href = safeHref(l.url)
                return (
                  <li key={l.url}>
                    {href
                      ? (
                          <a href={href} target='_blank' rel='noopener noreferrer nofollow'><ExternalLink size={16} /> {l.label}</a>
                        )
                      : l.label}
                    <span className='muted small'> {l.host}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {canManage && (
            <div className='announcement__actions'>
              {writable && (
                <button type='button' className='btn btn--ghost btn--sm' onClick={() => setEditing({ id: a.id, draft: draftOf(a) })}>
                  <Pencil size={16} /> Изменить
                </button>
              )}
              <button type='button' className='btn btn--ghost btn--sm' onClick={() => setRemoving(a)}><Trash2 size={16} /> Удалить</button>
            </div>
          )}
        </article>
      ))}
      {editing && (
        <AnnouncementForm
          initial={editing.draft}
          editing={Boolean(editing.id)}
          onlineLink={event.location?.online}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title='Удалить объявление?'
          text='Текст и ссылки будут стерты без возможности восстановления. У получателей уведомление останется с отметкой «Объявление удалено».'
          confirmLabel='Удалить'
          danger
          busy={busy}
          onConfirm={confirmRemove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </section>
  )
}

function AnnouncementForm ({ initial, editing, onlineLink, onSubmit, onClose }) {
  const { notify } = useNotifications()
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setLink = (i, patch) => set({ links: draft.links.map((l, j) => (j === i ? { ...l, ...patch } : l)) })

  async function submit (e) {
    e.preventDefault()
    const found = validateDraft(draft)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      await onSubmit(draft)
    } catch (err) {
      const fields = getFieldErrors(err)
      setErrors(fields)
      if (!Object.keys(fields).length) notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  const materials = draft.kind === 'materials'
  return (
    <Modal
      title={editing ? 'Изменить объявление' : 'Новое объявление'}
      onClose={onClose}
      footer={(
        <>
          <button type='button' className='btn btn--ghost' onClick={onClose}>Отмена</button>
          <button type='submit' form='announcement-form' className='btn btn--primary' disabled={busy}>
            {busy ? 'Подождите…' : editing ? 'Сохранить' : 'Опубликовать'}
          </button>
        </>
      )}
    >
      <form id='announcement-form' className='stack' onSubmit={submit} noValidate>
        <div className='form__row'>
          <Field label='Тип' error={errors.kind}>
            <select value={draft.kind} disabled={editing} onChange={(e) => set({ kind: e.target.value })}>
              <option value='info'>Объявление</option>
              <option value='materials'>Материалы (ссылки)</option>
            </select>
          </Field>
          <Field label='Кому' error={errors.audience} hint={materials ? 'Материалы – только активным участникам' : null}>
            <select value={materials ? 'participants' : draft.audience} disabled={editing || materials} onChange={(e) => set({ audience: e.target.value })}>
              <option value='participants'>{AUDIENCE_LABELS.participants}</option>
              <option value='participants_and_waiting'>{AUDIENCE_LABELS.participants_and_waiting}</option>
            </select>
          </Field>
        </div>
        {editing && <p className='muted small'>Тип и адресатов изменить нельзя: для этого удалите объявление и опубликуйте новое.</p>}
        {!materials && draft.audience === 'participants_and_waiting' && onlineLink && (
          <p className='notice'>Ожидающим нельзя отправлять ссылку подключения: она доступна только участникам.</p>
        )}
        <Field label='Заголовок' error={errors.title}>
          <input value={draft.title} maxLength={LIMITS.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label='Текст' error={errors.body} hint={`${draft.body.length} / ${LIMITS.body}`}>
          <textarea value={draft.body} maxLength={LIMITS.body} rows={5} onChange={(e) => set({ body: e.target.value })} />
        </Field>
        <fieldset className='announcement-form__links'>
          <legend className='field__label'>Ссылки {materials ? '(от 1 до 5)' : '(до 5, необязательно)'}</legend>
          {errors.links && <span className='field__error'>{errors.links}</span>}
          {draft.links.map((l, i) => (
            <div key={i} className='announcement-form__link'>
              <Field label={`Адрес ${i + 1}`} error={errors[`links.${i}.url`]}>
                <input type='url' inputMode='url' placeholder='https://' value={l.url} maxLength={LIMITS.url} onChange={(e) => setLink(i, { url: e.target.value })} />
              </Field>
              <Field label='Подпись' error={errors[`links.${i}.label`]}>
                <input value={l.label} maxLength={LIMITS.label} onChange={(e) => setLink(i, { label: e.target.value })} />
              </Field>
              <button type='button' className='icon-btn' aria-label={`Убрать ссылку ${i + 1}`} onClick={() => set({ links: draft.links.filter((_, j) => j !== i) })}>
                <X size={16} />
              </button>
            </div>
          ))}
          {draft.links.length < LIMITS.links && (
            <button type='button' className='btn btn--soft btn--sm' onClick={() => set({ links: [...draft.links, { url: '', label: '' }] })}>
              <Plus size={16} /> Добавить ссылку
            </button>
          )}
        </fieldset>
      </form>
    </Modal>
  )
}

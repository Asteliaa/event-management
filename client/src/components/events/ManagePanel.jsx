import { useState } from 'react'
import { useNavigate } from 'react-router'
import { eventsApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { ConfirmDialog, Field, Modal } from '../ui/index.jsx'
import { EVENT_STATUS_LABELS, PHASE_LABELS } from '../../utils/format.js'

// Действия организатора-владельца и администратора с состоянием мероприятия (права проверяет сервер)
export default function ManagePanel ({ event, onChange }) {
  const { isAdmin } = useAuth()
  const { notify } = useNotifications()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [reason, setReason] = useState('')

  async function run (action, message) {
    setBusy(true)
    try {
      if (action === 'remove') {
        await eventsApi.remove(event.id)
        notify(message, 'success')
        navigate(isAdmin ? '/admin/events' : '/organizer')
        return
      }
      const updated = action === 'cancel' ? await eventsApi.cancel(event.id, reason) : await eventsApi[action](event.id)
      onChange((e) => ({ ...e, ...updated }))
      notify(message, 'success')
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
      setDialog(null)
    }
  }

  return (
    <section className='card panel stack'>
      <p className='ticket__label'>Управление</p>
      <p>Статус: <b>{EVENT_STATUS_LABELS[event.status]}</b>{event.phase && event.status === 'published' && `, ${PHASE_LABELS[event.phase].toLowerCase()}`}</p>
      {event.status === 'draft' && (
        <>
          <button type='button' className='btn btn--primary btn--block' disabled={busy} onClick={() => run('publish', 'Мероприятие опубликовано')}>Опубликовать</button>
          <button type='button' className='btn btn--ghost btn--block' disabled={busy} onClick={() => setDialog('remove')}>Удалить черновик</button>
        </>
      )}
      {event.status === 'published' && (
        <>
          {/* снять с публикации можно до начала и если регистраций не было (точнее проверяет сервер) */}
          {event.seatsTaken === 0 && event.phase === 'upcoming' && (
            <button type='button' className='btn btn--soft btn--block' disabled={busy} onClick={() => run('unpublish', 'Мероприятие снято с публикации')}>Снять с публикации</button>
          )}
          {event.phase !== 'finished' && (
            <button type='button' className='btn btn--ghost btn--block' disabled={busy} onClick={() => setDialog('cancel')}>Отменить мероприятие</button>
          )}
        </>
      )}
      {dialog === 'cancel' && (
        <Modal
          title='Отменить мероприятие?'
          onClose={() => setDialog(null)}
          footer={(
            <>
              <button type='button' className='btn btn--ghost' onClick={() => setDialog(null)}>Не отменять</button>
              <button type='button' className='btn btn--danger' disabled={busy || (event.phase === 'live' && reason.trim().length < 3)} onClick={() => run('cancel', 'Мероприятие отменено')}>Отменить мероприятие</button>
            </>
          )}
        >
          <p>Участники получат уведомление, напоминания будут отменены. История регистраций и чат сохранятся. Отмену нельзя вернуть.</p>
          {event.phase === 'live' && <p className='notice'>Мероприятие уже идет: укажите причину. Отметки о посещении сохранятся.</p>}
          <Field label={event.phase === 'live' ? 'Причина (обязательно, увидят участники)' : 'Причина (увидят участники)'}><textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </Modal>
      )}
      {dialog === 'remove' && (
        <ConfirmDialog
          title='Удалить черновик?'
          text={`«${event.title}» будет удален. Действие нельзя отменить.`}
          confirmLabel='Удалить'
          danger
          busy={busy}
          onConfirm={() => run('remove', 'Черновик удален')}
          onCancel={() => setDialog(null)}
        />
      )}
    </section>
  )
}

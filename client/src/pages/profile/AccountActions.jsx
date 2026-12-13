import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../../context/AuthContext.jsx'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { authApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { Field, Modal } from '../../components/ui/index.jsx'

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

export default function AccountActions () {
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

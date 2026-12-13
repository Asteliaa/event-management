import { useState } from 'react'
import ThemeSwitch from '../../components/ui/ThemeSwitch.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { authApi } from '../../api/index.js'
import { getErrorMessage, getFieldErrors } from '../../api/client.js'
import { Field } from '../../components/ui/index.jsx'
import AccountActions from './AccountActions.jsx'

export default function ProfileSettings () {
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

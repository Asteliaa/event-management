import { useState } from 'react'
import { Ban, Hourglass } from 'lucide-react'
import { eventsApi, waitlistApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { ConfirmDialog } from '../ui/index.jsx'
import AnswersModal from './AnswersModal.jsx'
import { track } from '../../analytics/plausible.js'

// Лист ожидания на странице мероприятия (К2): постановка с согласием на автоматическую запись,
// место в очереди, правка ответов и выход. Правила (порядок, пауза, сроки) проверяет сервер.
// form – вопросы формы мероприятия { formVersion, questions, prefill }; onFormChanged – обновить их
export default function WaitlistPanel ({ event, form, onFormChanged, onReload }) {
  const { notify } = useNotifications()
  const entry = event.myWaitlist
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  // окно с вопросами: { mode: 'join' | 'edit', form, initialAnswers, notice }
  const [answering, setAnswering] = useState(null)

  async function submitJoin (body) {
    await waitlistApi.join(event.id, body)
    track('Register', { eventId: event.id, waitlist: true })
    setAnswering(null)
    notify('Вы в листе ожидания. Когда освободится место, мы зарегистрируем вас и пришлем уведомление.', 'success')
    onReload()
  }

  async function join () {
    if (form?.questions.length) {
      setAnswering({
        mode: 'join',
        form,
        initialAnswers: form.prefill,
        notice: form.prefill?.length ? 'Подставлены ответы из прошлой регистрации. Проверьте их.' : null,
      })
      return
    }
    setBusy(true)
    try {
      await submitJoin({ formVersion: form?.formVersion ?? event.formVersion })
    } catch (err) {
      const error = err.response?.data?.error
      if (error?.code === 'FORM_CHANGED' && error.form) {
        setAnswering({ mode: 'join', form: error.form, notice: 'Организатор добавил вопросы. Ответьте на них и подтвердите.' })
        onFormChanged(error.form)
      } else {
        notify(getErrorMessage(err), 'error')
        onReload()
      }
    } finally {
      setBusy(false)
    }
  }

  async function openAnswers () {
    setBusy(true)
    try {
      const [own, fresh] = await Promise.all([waitlistApi.get(entry.id), eventsApi.questions(event.id)])
      setAnswering({ mode: 'edit', form: fresh, initialAnswers: own.answers.filter((a) => !a.question.hidden) })
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function saveAnswers (body) {
    try {
      await waitlistApi.updateAnswers(entry.id, body)
      setAnswering(null)
      notify('Ответы сохранены', 'success')
    } catch (err) {
      // место уже получено – карточка обновится и покажет регистрацию
      if (err.response?.data?.error?.code === 'WAITLIST_PROMOTED') {
        setAnswering(null)
        onReload()
      }
      throw err
    }
  }

  async function leave () {
    setBusy(true)
    try {
      await waitlistApi.leave(entry.id)
      notify('Вы вышли из листа ожидания', 'info')
    } catch (err) {
      notify(getErrorMessage(err), 'error')
    } finally {
      setBusy(false)
      setConfirmLeave(false)
      onReload()
    }
  }

  const questionsCount = form?.questions.length || 0
  return (
    <>
      {entry
        ? (
            <>
              <p className='status status--wait'><Hourglass size={20} /> Вы в листе ожидания</p>
              <p className='queue-pos'><span className='display'>{entry.ahead + 1}</span><span>{entry.ahead === 0 ? 'Вы первый в очереди' : `место в очереди, впереди ${entry.ahead}`}</span></p>
              <p className='muted small'>
                Когда освободится место, вы будете зарегистрированы автоматически и получите уведомление.
                До этого ссылка подключения, чат и напоминания недоступны.
              </p>
              {!event.registrationOpen && <p className='notice'>Прием регистраций приостановлен организатором. Очередь сохраняется.</p>}
              {questionsCount > 0 && (
                <button type='button' className='btn btn--soft btn--block' onClick={openAnswers} disabled={busy}>Изменить ответы</button>
              )}
              <button type='button' className='btn btn--ghost btn--block' onClick={() => setConfirmLeave(true)} disabled={busy}>Выйти из листа ожидания</button>
            </>
          )
        : (
            <>
              <p className='status status--danger'><Ban size={20} /> Все места заняты</p>
              <p className='muted small'>
                Можно встать в лист ожидания: освободившиеся места достаются по порядку очереди, сразу и без подтверждения.
                {questionsCount > 0 && ` Перед этим организатор просит ответить на вопросы (${questionsCount}).`}
              </p>
              <label className='checkbox'>
                <input type='checkbox' checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                {' '}Зарегистрировать меня автоматически, когда освободится место
              </label>
              <button type='button' className='btn btn--primary btn--block btn--lg' onClick={join} disabled={busy || !consent}>
                {busy ? 'Подождите…' : 'Встать в очередь'}
              </button>
            </>
          )}
      {answering && (
        <AnswersModal
          title={answering.mode === 'join' ? 'Лист ожидания' : 'Мои ответы'}
          form={answering.form}
          initialAnswers={answering.initialAnswers}
          notice={answering.notice}
          submitLabel={answering.mode === 'join' ? 'Встать в лист ожидания' : 'Сохранить ответы'}
          onSubmit={answering.mode === 'join' ? submitJoin : saveAnswers}
          onFormChanged={onFormChanged}
          onClose={() => setAnswering(null)}
        />
      )}
      {confirmLeave && (
        <ConfirmDialog
          title='Выйти из листа ожидания?'
          text='Ваше место в очереди и ответы на вопросы будут удалены. Если встать снова, вы окажетесь в конце очереди.'
          confirmLabel='Выйти'
          danger
          busy={busy}
          onConfirm={leave}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </>
  )
}

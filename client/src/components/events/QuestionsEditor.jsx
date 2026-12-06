import { useState } from 'react'
import { ArrowDown, ArrowUp, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react'
import { eventsApi } from '../../api/index.js'
import { getErrorMessage, getFieldErrors } from '../../api/client.js'
import { useNotifications } from '../../context/NotificationContext.jsx'
import { useFetch } from '../../hooks/useFetch.js'
import { ConfirmDialog, Field, Spinner } from '../ui/index.jsx'
import { QUESTION_KIND_LABELS } from '../../utils/answers.js'

const MAX_ACTIVE = 10
const EMPTY = { kind: 'text', label: '', help: '', required: false, options: [{ label: '' }, { label: '' }] }

// Тело запроса из черновика вопроса
const toBody = (d, locked) => {
  if (locked) return { help: d.help.trim(), ...(d.required === false && { required: false }) }
  return {
    kind: d.kind,
    label: d.label.trim(),
    help: d.help.trim(),
    required: d.required,
    ...(d.kind === 'choice' && { options: d.options.map((o) => ({ ...(o.id && { id: o.id }), label: o.label.trim() })) }),
  }
}

// Форма одного вопроса. У зафиксированного вопроса можно изменить только подсказку и снять обязательность
function QuestionDraft ({ initial, locked, formLocked, busy, onSave, onCancel, errors }) {
  const [d, setD] = useState(initial)
  const set = (key) => (e) => setD((x) => ({ ...x, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const setOption = (i, label) => setD((x) => ({ ...x, options: x.options.map((o, j) => (j === i ? { ...o, label } : o)) }))
  // после первой регистрации новый или незафиксированный вопрос нельзя сделать обязательным
  const requiredBlocked = (locked || formLocked) && !initial.required

  return (
    <div className='stack notice'>
      {locked && <p className='small'>На вопрос уже есть регистрации: тип, формулировку и варианты менять нельзя. Подсказку уточняйте без изменения смысла.</p>}
      <div className='form__row'>
        <Field label='Вид вопроса' error={errors.kind}>
          <select value={d.kind} onChange={set('kind')} disabled={locked}>
            {Object.entries(QUESTION_KIND_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label='Формулировка *' error={errors.label}>
          <input value={d.label} maxLength={200} onChange={set('label')} disabled={locked} />
        </Field>
      </div>
      <Field label='Подсказка' error={errors.help} hint='Необязательно, до 300 символов'>
        <input value={d.help} maxLength={300} onChange={set('help')} />
      </Field>
      {d.kind === 'choice' && (
        <div className='stack'>
          <span className='field__label'>Варианты (от 2 до 10)</span>
          {errors.options && <span className='field__error'>{errors.options}</span>}
          {d.options.map((o, i) => (
            <div key={o.id || `new-${i}`} className='row'>
              <input value={o.label} maxLength={100} onChange={(e) => setOption(i, e.target.value)} disabled={locked} aria-label={`Вариант ${i + 1}`} />
              {!locked && d.options.length > 2 && (
                <button type='button' className='icon-btn' aria-label='Удалить вариант' onClick={() => setD((x) => ({ ...x, options: x.options.filter((_, j) => j !== i) }))}><X size={16} /></button>
              )}
            </div>
          ))}
          {!locked && d.options.length < 10 && (
            <button type='button' className='btn btn--ghost btn--sm' onClick={() => setD((x) => ({ ...x, options: [...x.options, { label: '' }] }))}><Plus size={16} /> Вариант</button>
          )}
        </div>
      )}
      <label className='checkbox' title={requiredBlocked ? 'После первой регистрации вопрос нельзя сделать обязательным' : ''}>
        <input type='checkbox' checked={d.required} onChange={set('required')} disabled={requiredBlocked && !d.required} /> Обязательный
      </label>
      {requiredBlocked && <p className='muted small'>На мероприятие уже есть регистрации: вопрос может быть только необязательным{locked ? '' : ', после сохранения его вид, формулировку и варианты изменить будет нельзя'}.</p>}
      {d.kind === 'checkbox' && (
        <p className='muted small'>
          Обязательный флажок – условие записи (например, «Возьму документ для пропуска»). Не используйте его для согласия
          на рассылки: сам по себе флажок не является юридически оформленным согласием.
        </p>
      )}
      <div className='row'>
        <button type='button' className='btn btn--ghost' onClick={onCancel}>Отмена</button>
        <button type='button' className='btn btn--primary' disabled={busy} onClick={() => onSave(toBody(d, locked))}>{busy ? 'Сохранение…' : 'Сохранить вопрос'}</button>
      </div>
    </div>
  )
}

// Вопросы регистрационной формы мероприятия (К1): добавление, правка, порядок, скрытие, удаление.
// Правила фиксации проверяет сервер; здесь они только подсказываются
export default function QuestionsEditor ({ event }) {
  const { notify } = useNotifications()
  const { data, loading, error, reload } = useFetch((signal) => eventsApi.questions(event.id, signal), [event.id])
  const [editing, setEditing] = useState(null) // 'new' | id вопроса
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [hiding, setHiding] = useState(null)

  // фаза вычисляется сервером (upcoming – до начала); у черновика без даты фазы нет
  const editable = event.status !== 'cancelled' && (!event.startsAt || event.phase === 'upcoming')
  const all = data?.managed || []
  const active = all.filter((q) => !q.hidden)
  const hidden = all.filter((q) => q.hidden)

  async function run (action, success) {
    setBusy(true)
    setErrors({})
    try {
      await action()
      if (success) notify(success, 'success')
      setEditing(null)
      setHiding(null)
      reload()
      return true
    } catch (err) {
      setErrors(getFieldErrors(err))
      notify(getErrorMessage(err), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  const move = (index, delta) => {
    const ids = active.map((q) => q.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]]
    run(() => eventsApi.reorderQuestions(event.id, ids))
  }

  return (
    <section className='card panel form'>
      <h2 className='form__section-title'>Вопросы регистрации</h2>
      <p className='muted small'>
        Участник отвечает на них при записи и может изменить ответы до начала. Ответы видят только организатор и администратор.
        После первой регистрации вопросы фиксируются, а новые вопросы (только необязательные) фиксируются сразу при добавлении:
        можно уточнить подсказку, порядок, снять обязательность или скрыть вопрос.
      </p>
      {loading && !data && <Spinner />}
      {error && <p className='notice notice--danger'>{error}</p>}
      {!editable && <p className='notice'>{event.status === 'cancelled' ? 'Мероприятие отменено' : 'Мероприятие уже началось'}: вопросы формы больше не меняются.</p>}
      {data && active.length === 0 && <p className='muted'>Вопросов нет: запись в один клик.</p>}
      <ol className='stack'>
        {active.map((q, i) => (
          <li key={q.id}>
            {editing === q.id
              ? (
                  <QuestionDraft
                    initial={{ kind: q.kind, label: q.label, help: q.help || '', required: q.required, options: q.options || EMPTY.options }}
                    locked={q.locked}
                    formLocked={data.formLocked}
                    busy={busy}
                    errors={errors}
                    onCancel={() => setEditing(null)}
                    onSave={(body) => run(() => eventsApi.updateQuestion(event.id, q.id, body), 'Вопрос сохранен')}
                  />
                )
              : (
                  <div className='row'>
                    <div>
                      <b>{q.label}</b>{q.required && ' *'}
                      <small className='muted'> {QUESTION_KIND_LABELS[q.kind]}{q.locked ? ', зафиксирован' : ''}, ответов: {q.answersCount}</small>
                      {q.options && <small className='muted'> Варианты: {q.options.map((o) => o.label).join(', ')}</small>}
                      {q.help && <small className='muted'> {q.help}</small>}
                    </div>
                    {editable && (
                      <div className='toolbar'>
                        <button type='button' className='icon-btn' aria-label='Выше' disabled={busy || i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                        <button type='button' className='icon-btn' aria-label='Ниже' disabled={busy || i === active.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                        <button type='button' className='icon-btn' aria-label='Изменить' onClick={() => { setErrors({}); setEditing(q.id) }}><Pencil size={16} /></button>
                        {q.locked
                          ? (
                              <button type='button' className='icon-btn' aria-label='Скрыть' onClick={() => setHiding(q)}><EyeOff size={16} /></button>
                            )
                          : (
                              <button type='button' className='icon-btn' aria-label='Удалить' disabled={busy} onClick={() => run(() => eventsApi.removeQuestion(event.id, q.id), 'Вопрос удален')}><Trash2 size={16} /></button>
                            )}
                      </div>
                    )}
                  </div>
                )}
          </li>
        ))}
      </ol>
      {editable && data && (editing === 'new'
        ? (
            <QuestionDraft
              initial={EMPTY}
              locked={false}
              formLocked={data.formLocked}
              busy={busy}
              errors={errors}
              onCancel={() => setEditing(null)}
              onSave={(body) => run(() => eventsApi.addQuestion(event.id, body), 'Вопрос добавлен')}
            />
          )
        : (
            <button type='button' className='btn btn--soft' disabled={active.length >= MAX_ACTIVE} onClick={() => { setErrors({}); setEditing('new') }}>
              <Plus size={16} /> Добавить вопрос{active.length >= MAX_ACTIVE ? ' (не больше 10)' : ''}
            </button>
          ))}
      {hidden.length > 0 && (
        <details>
          <summary className='muted'>Скрытые вопросы ({hidden.length})</summary>
          <ul>{hidden.map((q) => <li key={q.id}>{q.label} <small className='muted'>ответов: {q.answersCount}</small></li>)}</ul>
        </details>
      )}
      {hiding && (
        <ConfirmDialog
          title='Скрыть вопрос?'
          text='Вопрос больше не будут задавать, вернуть его нельзя. Прежние ответы останутся в списке участников и в CSV.'
          confirmLabel='Скрыть'
          busy={busy}
          onConfirm={() => run(() => eventsApi.updateQuestion(event.id, hiding.id, { hidden: true }), 'Вопрос скрыт')}
          onCancel={() => setHiding(null)}
        />
      )}
    </section>
  )
}

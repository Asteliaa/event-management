import { useState } from 'react';
import { getErrorMessage, getFieldErrors } from '../../api/client.js';
import { useNotifications } from '../../context/NotificationContext.jsx';
import { Field, Modal } from '../ui/index.jsx';
import { TEXT_MAX, initialValues, mergeValues, toAnswers, validateValues } from '../../utils/answers.js';

// Поля вопросов регистрационной формы (К1)
export function QuestionFields({ questions, values, onChange, errors }) {
  const set = (id, value) => onChange({ ...values, [id]: value });
  return questions.map((q) => {
    const error = errors[`answers.${q.id}`];
    const label = `${q.label}${q.required ? ' *' : ''}`;
    if (q.kind === 'checkbox') {
      return (
        <div key={q.id} className={`field ${error ? 'field--error' : ''}`}>
          <label className="checkbox">
            <input type="checkbox" checked={values[q.id] === true} onChange={(e) => set(q.id, e.target.checked)} /> {label}
          </label>
          {error ? <span className="field__error">{error}</span> : q.help && <span className="field__hint">{q.help}</span>}
        </div>
      );
    }
    if (q.kind === 'choice') {
      return (
        <Field key={q.id} label={label} error={error} hint={q.help}>
          <select value={values[q.id] || ''} onChange={(e) => set(q.id, e.target.value)}>
            <option value="">{q.required ? 'Выберите вариант' : 'Не выбрано'}</option>
            {q.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </Field>
      );
    }
    return (
      <Field key={q.id} label={label} error={error} hint={q.help}>
        <input value={values[q.id] || ''} maxLength={TEXT_MAX} onChange={(e) => set(q.id, e.target.value)} />
      </Field>
    );
  });
}

// Окно с вопросами формы: запись на мероприятие или правка своих ответов.
// Если организатор изменил форму, пока ее заполняли (FORM_CHANGED), показывается актуальная форма,
// совместимые введенные ответы сохраняются, и пользователь подтверждает еще раз
// onFormChanged – обновить данные страницы (число вопросов, версия формы), когда сервер ответил FORM_CHANGED
export default function AnswersModal({ title, form, initialAnswers, notice, submitLabel, onSubmit, onFormChanged, onClose }) {
  const { notify } = useNotifications();
  const [current, setCurrent] = useState(form);
  const [values, setValues] = useState(() => initialValues(form.questions, initialAnswers));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(notice);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const found = validateValues(current.questions, values);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSubmit({ formVersion: current.formVersion, answers: toAnswers(current.questions, values) });
    } catch (err) {
      const error = err.response?.data?.error;
      if (error?.code === 'FORM_CHANGED' && error.form) {
        setCurrent(error.form);
        setValues((v) => mergeValues(error.form.questions, v));
        setErrors({});
        setMessage('Организатор изменил вопросы, пока вы заполняли форму. Проверьте ответы и подтвердите еще раз.');
        onFormChanged?.(error.form);
      } else {
        setErrors(getFieldErrors(err));
        notify(getErrorMessage(err), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>Отмена</button>
          <button type="submit" form="answers-form" className="btn btn--primary" disabled={busy}>{busy ? 'Подождите…' : submitLabel}</button>
        </>
      )}
    >
      <form id="answers-form" className="stack" onSubmit={submit} noValidate>
        {message && <p className="notice">{message}</p>}
        {current.questions.length === 0 && <p className="muted">Вопросов к регистрации нет.</p>}
        <QuestionFields questions={current.questions} values={values} onChange={setValues} errors={errors} />
        <p className="muted small">Ответы увидят только организатор мероприятия и администратор.</p>
      </form>
    </Modal>
  );
}

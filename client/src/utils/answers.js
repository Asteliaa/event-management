// Ответы на вопросы регистрационной формы (К1): значения полей формы ↔ тело запроса.
// Значения хранятся по id вопроса: строка для текста, id варианта для выбора, boolean для флажка.
// Сервер проверяет все то же самое; клиентская проверка только подсказывает до отправки

export const TEXT_MAX = 500;

export const QUESTION_KIND_LABELS = { text: 'Короткий текст', choice: 'Один вариант из списка', checkbox: 'Флажок подтверждения' };

const emptyValue = (q) => (q.kind === 'checkbox' ? false : '');

// Совместимо ли значение с вопросом (тот же вид, вариант существует)
export function isCompatible(question, value) {
  if (value === undefined || value === null) return false;
  if (question.kind === 'checkbox') return typeof value === 'boolean';
  if (typeof value !== 'string') return false;
  if (question.kind === 'choice') return value === '' || question.options.some((o) => o.id === value);
  return true;
}

// Начальные значения: из прежних ответов (prefill или собственные ответы), только совместимые
export function initialValues(questions, answers = []) {
  const given = new Map(answers.map((a) => [String(a.question?.id ?? a.question), a.value]));
  return Object.fromEntries(questions.map((q) => {
    const v = given.get(q.id);
    return [q.id, isCompatible(q, v) ? v : emptyValue(q)];
  }));
}

// После FORM_CHANGED: введенное сохраняется для вопросов, которые остались и совместимы
export function mergeValues(questions, values = {}) {
  return Object.fromEntries(questions.map((q) => [q.id, isCompatible(q, values[q.id]) ? values[q.id] : emptyValue(q)]));
}

// Тело запроса: пустые необязательные текст и выбор не отправляются, флажок – всегда boolean
export function toAnswers(questions, values) {
  return questions.flatMap((q) => {
    const v = values[q.id];
    if (q.kind === 'checkbox') return [{ question: q.id, value: v === true }];
    const s = typeof v === 'string' ? v.trim() : '';
    return s ? [{ question: q.id, value: s }] : [];
  });
}

// Ошибки по вопросам; ключ – как в ответе сервера: answers.<id>
export function validateValues(questions, values) {
  const errors = {};
  for (const q of questions) {
    const v = values[q.id];
    const key = `answers.${q.id}`;
    if (q.kind === 'text') {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s.length > TEXT_MAX) errors[key] = `Ответ не длиннее ${TEXT_MAX} символов`;
      else if (q.required && !s) errors[key] = 'Ответьте на обязательный вопрос';
    } else if (q.kind === 'choice') {
      if (q.required && !v) errors[key] = 'Выберите вариант';
    } else if (q.required && v !== true) {
      errors[key] = 'Отметьте обязательный флажок';
    }
  }
  return errors;
}

// Ответ для показа: «вопрос – значение», скрытые вопросы помечаются
export const answerLine = (a) => `${a.question.label}${a.question.hidden ? ' (вопрос скрыт)' : ''}: ${a.display || '—'}`;

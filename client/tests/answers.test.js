// Ответы на вопросы формы: подстановка, слияние после FORM_CHANGED, тело запроса и проверка (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialValues, mergeValues, toAnswers, validateValues } from '../src/utils/answers.js';

const questions = [
  { id: '1', kind: 'text', label: 'Компания', required: true },
  { id: '2', kind: 'choice', label: 'Уровень', required: false, options: [{ id: 'oa', label: 'А' }, { id: 'ob', label: 'Б' }] },
  { id: '3', kind: 'checkbox', label: 'Документ', required: true },
];

test('подстановка берет только совместимые значения', () => {
  const v = initialValues(questions, [
    { question: '1', value: 'Ромашка' }, { question: '2', value: 'oz' }, { question: '3', value: 'true' }, { question: '9', value: 'x' },
  ]);
  assert.deepEqual(v, { 1: 'Ромашка', 2: '', 3: false });
  // собственные ответы приходят с объектом question
  assert.equal(initialValues(questions, [{ question: { id: '2' }, value: 'ob' }])['2'], 'ob');
});

test('слияние после изменения формы сохраняет совместимое введенное', () => {
  const changed = [questions[0], { ...questions[1], options: [{ id: 'oa', label: 'А' }] }, { id: '4', kind: 'text', label: 'Новый' }];
  assert.deepEqual(mergeValues(changed, { 1: 'Ромашка', 2: 'ob', 3: true }), { 1: 'Ромашка', 2: '', 4: '' });
});

test('тело запроса: пустые необязательные не отправляются, флажок – boolean', () => {
  assert.deepEqual(toAnswers(questions, { 1: '  Ромашка ', 2: '', 3: false }), [
    { question: '1', value: 'Ромашка' }, { question: '3', value: false },
  ]);
});

test('проверка обязательности и длины', () => {
  assert.deepEqual(Object.keys(validateValues(questions, { 1: ' ', 2: '', 3: false })).sort(), ['answers.1', 'answers.3']);
  assert.ok(validateValues(questions, { 1: 'x'.repeat(501), 3: true })['answers.1']);
  assert.deepEqual(validateValues(questions, { 1: 'ok', 3: true }), {});
});

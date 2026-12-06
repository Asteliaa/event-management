// Демо-учетные записи на странице входа: без флага блок не отображается (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoAccountsHint } from '../src/utils/demoAccounts.js';

test('без флага подсказка не рендерится', () => {
  assert.equal(demoAccountsHint({}), null);
  assert.equal(demoAccountsHint({ VITE_SHOW_DEMO_ACCOUNTS: 'false' }), null);
  assert.equal(demoAccountsHint({ VITE_SHOW_DEMO_ACCOUNTS: '' }), null);
  assert.equal(demoAccountsHint({ VITE_SHOW_DEMO_ACCOUNTS: '1' }), null);
});

test('с флагом true подсказка есть', () => {
  assert.match(demoAccountsHint({ VITE_SHOW_DEMO_ACCOUNTS: 'true' }), /admin@demo\.meetgrid\.local/);
});

test('подсказка не содержит паролей', () => {
  const hint = demoAccountsHint({ VITE_SHOW_DEMO_ACCOUNTS: 'true' });
  assert.doesNotMatch(hint, /user12345|admin12345/);
  assert.doesNotMatch(hint, /пароль\s+\S*\d{4}/i);
});

test('вне Vite (нет import.meta.env) подсказка выключена', () => {
  assert.equal(demoAccountsHint(), null);
});

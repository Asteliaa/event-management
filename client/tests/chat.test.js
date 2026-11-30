// Чат: ключ повторной отправки и слияние сообщений без дублей (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendMessage, clientMsgIdFor, newClientMsgId } from '../src/utils/chat.js';

const SERVER_FORMAT = /^[A-Za-z0-9_-]{8,64}$/;

test('ключ соответствует формату сервера, в том числе без crypto.randomUUID', () => {
  assert.match(newClientMsgId(), SERVER_FORMAT);
  const fallback = newClientMsgId({ getRandomValues: (a) => a.fill(171) });
  assert.equal(fallback, 'ab'.repeat(16));
  assert.match(fallback, SERVER_FORMAT);
});

test('повтор того же текста использует тот же ключ, новый текст – новый', () => {
  let n = 0;
  const create = () => `key-${++n}-xxxxx`;
  assert.equal(clientMsgIdFor(null, 'Привет', create), 'key-1-xxxxx');
  const pending = { text: 'Привет', id: 'key-1-xxxxx' };
  assert.equal(clientMsgIdFor(pending, 'Привет', create), 'key-1-xxxxx');
  assert.equal(clientMsgIdFor(pending, 'Привет!', create), 'key-2-xxxxx');
});

test('сообщение с тем же id не добавляется дважды', () => {
  const list = [{ id: 'a', text: '1' }];
  assert.equal(appendMessage(list, { id: 'a', text: '1' }), list);
  assert.deepEqual(appendMessage(list, { id: 'b', text: '2' }).map((m) => m.id), ['a', 'b']);
});

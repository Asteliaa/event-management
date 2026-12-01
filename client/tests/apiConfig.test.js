// Адреса API и прокси Vite в режиме разработки (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiUrl, resolveSocketUrl } from '../src/api/config.js';
import config from '../vite.config.js';

test('dev: клиент ходит на относительный адрес, VITE_API_URL его переопределяет', () => {
  assert.equal(resolveApiUrl({ DEV: true }), '/api/v1');
  assert.equal(resolveApiUrl({ DEV: true, VITE_API_URL: 'http://api.local/api/v1' }), 'http://api.local/api/v1');
});

test('prod: адрес берется из VITE_API_URL, без него прежний запасной адрес', () => {
  assert.equal(resolveApiUrl({ VITE_API_URL: 'https://eventhub-api.example.com/api/v1' }), 'https://eventhub-api.example.com/api/v1');
  assert.equal(resolveApiUrl({}), 'http://localhost:3000/api/v1');
});

test('Socket.IO: относительный адрес API – источник страницы, полный – источник сервера, VITE_SOCKET_URL приоритетнее', () => {
  assert.equal(resolveSocketUrl('/api/v1', 'http://localhost:5173', {}), 'http://localhost:5173');
  assert.equal(resolveSocketUrl('https://api.example.com/api/v1', 'https://app.example.com', {}), 'https://api.example.com');
  assert.equal(resolveSocketUrl('/api/v1', 'http://localhost:5173', { VITE_SOCKET_URL: 'http://localhost:3000' }), 'http://localhost:3000');
});

test('Vite проксирует /api и Socket.IO (ws: true) на сервер', () => {
  const { proxy } = config.server;
  assert.match(proxy['/api'].target, /^http:\/\/localhost:\d+$|^https?:\/\//);
  assert.equal(proxy['/socket.io'].ws, true);
  assert.equal(proxy['/socket.io'].target, proxy['/api'].target);
});

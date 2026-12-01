// Адреса API и Socket.IO. В режиме разработки (npm run dev) клиент ходит на относительные адреса,
// а Vite проксирует /api и /socket.io на сервер (vite.config.js): для браузера это один источник, CORS не задействован.
// В публичной сборке адрес API берется из VITE_API_URL, как и раньше
export function resolveApiUrl(env = import.meta.env ?? {}) {
  if (env.VITE_API_URL) return env.VITE_API_URL;
  return env.DEV ? '/api/v1' : 'http://localhost:3000/api/v1';
}

// Адрес Socket.IO: VITE_SOCKET_URL, иначе источник адреса API (для относительного адреса – страница клиента, ее проксирует Vite)
export function resolveSocketUrl(apiUrl, origin, env = import.meta.env ?? {}) {
  return env.VITE_SOCKET_URL || new URL(apiUrl, origin).origin;
}

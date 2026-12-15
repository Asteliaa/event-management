export function resolveApiUrl (env = import.meta.env ?? {}) {
  if (env.VITE_API_URL) return env.VITE_API_URL
  return env.DEV ? '/api/v1' : 'http://localhost:5000/api/v1'
}

export function resolveSocketUrl (apiUrl, origin, env = import.meta.env ?? {}) {
  return env.VITE_SOCKET_URL || new URL(apiUrl, origin).origin
}

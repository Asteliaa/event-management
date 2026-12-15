export function newClientMsgId (cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function clientMsgIdFor (pending, text, create = newClientMsgId) {
  return pending && pending.text === text ? pending.id : create()
}

export function appendMessage (list, message) {
  return list.some((m) => m.id === message.id) ? list : [...list, message]
}

// Чат мероприятия: ключ повторной отправки и слияние сообщений без дублей

// Ключ сообщения (clientMsgId) создает клиент. Повтор с тем же ключом и текстом сервер не сохраняет повторно,
// а возвращает уже сохраненное сообщение. crypto.randomUUID есть не во всех контекстах (только https и localhost),
// поэтому запасной вариант – случайные байты crypto.getRandomValues
export function newClientMsgId(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Ключ для отправки: тот же, если повторяется неподтвержденный текст (сбой сети, таймаут), иначе новый
export function clientMsgIdFor(pending, text, create = newClientMsgId) {
  return pending && pending.text === text ? pending.id : create();
}

// Добавляет сообщение, если его еще нет в списке (повтор, событие и подтверждение одного сообщения)
export function appendMessage(list, message) {
  return list.some((m) => m.id === message.id) ? list : [...list, message];
}

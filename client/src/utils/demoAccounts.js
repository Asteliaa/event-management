// Демо-учетные записи на странице входа показываются только при VITE_SHOW_DEMO_ACCOUNTS=true:
// в dev и в docker-compose.yml флаг включен, в публичной сборке по умолчанию выключен.
// Возвращает текст подсказки или null (тогда блок не отображается)
export function demoAccountsHint(env = import.meta.env ?? {}) {
  if (env.VITE_SHOW_DEMO_ACCOUNTS !== 'true') return null;
  return 'Для проверки (после npm run seed): admin@demo.eventhub.local, пароль admin12345 (администратор) или anna@demo.eventhub.local, пароль user12345.';
}

// Демо-учетные записи на странице входа показываются только при VITE_SHOW_DEMO_ACCOUNTS=true:
// в dev и в docker-compose.yml флаг включен, в публичной сборке по умолчанию выключен.
// Подсказка содержит только адреса: пароли задаются переменными окружения при seed и здесь не публикуются.
// Возвращает текст подсказки или null (тогда блок не отображается)
export function demoAccountsHint(env = import.meta.env ?? {}) {
  if (env.VITE_SHOW_DEMO_ACCOUNTS !== 'true') return null;
  return 'Демо-учетные записи (после npm run seed): admin@demo.meetgrid.local (администратор), organizer@demo.meetgrid.local (организатор), anna@demo.meetgrid.local (участник). Пароли задаются при запуске seed.';
}

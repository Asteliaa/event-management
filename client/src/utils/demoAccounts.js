export function demoAccountsHint (env = import.meta.env ?? {}) {
  if (env.VITE_SHOW_DEMO_ACCOUNTS !== 'true') return null
  return 'Демо-учетные записи (после npm run seed): admin@demo.meetgrid.local (администратор), organizer@demo.meetgrid.local (организатор), anna@demo.meetgrid.local (участник). Пароли задаются при запуске seed.'
}

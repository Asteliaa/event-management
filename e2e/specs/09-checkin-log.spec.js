const { test, expect } = require('@playwright/test')
const { organizerToken, createEvent, register, registerFor, asUser, auth, api, unwrap } = require('../helpers')

// Журнал сканов чек-ина (MongoDB): два скана одного билета и поддельный код видны на вкладке «Вход» статистики мероприятия
test('вкладка «Вход»: впущен, повторная попытка и отказ попадают в журнал и в статистику', async ({ browser }) => {
  const orgToken = await organizerToken()
  const http = await api()
  const soon = await createEvent(orgToken, { capacity: 5 }, 60)
  const guest = await register('Гость Журнала')
  const reg = await registerFor(guest.token, soon.id)
  const ticket = await unwrap(await http.get(`/api/v1/registrations/${reg.id}/ticket`, { headers: auth(guest.token) }))
  const scan = (token, method) => http.post(`/api/v1/events/${soon.id}/check-in`, { headers: auth(orgToken), data: { token, method } })

  expect((await scan(ticket.token, 'camera')).ok()).toBeTruthy()
  expect((await scan(ticket.token, 'camera')).ok()).toBeTruthy()
  expect((await scan('EH1.поддельный.код', 'manual')).status()).toBe(422)

  // запись в журнал идет после ответа сканеру: ждем появления всех трех попыток
  await expect.poll(async () => {
    const stats = await unwrap(await http.get(`/api/v1/events/${soon.id}/check-in/stats`, { headers: auth(orgToken) }))
    return stats.totals.total
  }, { timeout: 15_000 }).toBe(3)
  const stats = await unwrap(await http.get(`/api/v1/events/${soon.id}/check-in/stats`, { headers: auth(orgToken) }))
  expect(stats.totals).toMatchObject({ admitted: 1, already: 1, rejected: 1 })
  expect(stats.reasons).toEqual([{ reason: 'INVALID_SIGNATURE', count: 1 }])
  expect(JSON.stringify(stats)).not.toContain(ticket.token)

  // участник не видит журнал
  expect((await http.get(`/api/v1/events/${soon.id}/check-in/stats`, { headers: auth(guest.token) })).status()).toBe(403)

  const ctx = await browser.newContext()
  await asUser(ctx, orgToken)
  const page = await ctx.newPage()
  await page.goto('/organizer')
  await page.waitForLoadState('networkidle')
  // список мероприятий постраничный: листаем, пока не найдем свое
  const row = page.getByRole('row').filter({ hasText: soon.title }).first()
  for (let i = 0; i < 10; i++) {
    if (await row.waitFor({ timeout: 2500 }).then(() => true, () => false)) break
    const next = page.getByRole('button', { name: 'Вперед' })
    if (!(await next.isEnabled())) break
    await next.click()
  }
  await row.getByRole('button', { name: 'Статистика' }).click()
  await page.getByRole('tab', { name: 'Вход' }).click()
  await expect(page.getByText('Повторные попытки')).toBeVisible()
  await expect(page.getByText('Подпись не совпала: ')).toBeVisible()
  await expect(page.getByText('Гость Журнала').first()).toBeVisible()
  await ctx.close()
})

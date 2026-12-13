const { test, expect } = require('@playwright/test')
const { organizerToken, createEvent } = require('../helpers')

// Ближайший выходной день, в который мероприятие начнется не раньше чем через полчаса (20:00 UTC – вечер и в Минске, и в Варшаве)
function nextWeekendStart () {
  const now = Date.now()
  for (let d = 0; d < 9; d += 1) {
    const base = new Date(now + d * 864e5)
    const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 20, 0))
    if ([0, 6].includes(start.getUTCDay()) && start.getTime() > now + 30 * 60e3) return start
  }
  throw new Error('нет выходного дня в ближайшие дни')
}

// Сценарий идет в режиме правил: AI_API_KEY на стенде не задан, обращений к языковой модели нет
test('помощник Грид: главная → «Да, давай» → «онлайн на выходных» → карточка → страница мероприятия', async ({ page }) => {
  const start = nextWeekendStart()
  const ev = await createEvent(await organizerToken(), {
    location: { online: true, url: 'https://example.test/e2e-room' },
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(),
    capacity: 50,
  })
  expect(ev.id).toBeTruthy()

  await page.goto('/')
  await expect(page.getByText('Помочь с выбором?')).toBeVisible()
  await page.getByRole('button', { name: 'Да, давай' }).click()

  const chat = page.getByRole('dialog', { name: 'Грид, помощник по выбору' })
  await expect(chat).toBeVisible()
  const input = chat.getByLabel('Сообщение Гриду')
  await expect(input).toBeFocused()
  await input.fill('онлайн на выходных')
  await chat.getByRole('button', { name: 'Отправить' }).click()

  // режим правил: без строки про языковую модель, с карточками из базы и ссылкой в каталог
  const card = chat.locator('a.assistant-card').first()
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(chat.getByText('Ответы готовит языковая модель')).toHaveCount(0)
  await expect(chat.getByRole('link', { name: 'Показать все в каталоге' })).toBeVisible()

  const title = (await card.locator('.assistant-card__title').innerText()).trim()
  await card.click()
  await expect(page).toHaveURL(/\/events\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
})

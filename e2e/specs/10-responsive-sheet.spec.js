/* global document, window, getComputedStyle, location, Event */
const { test, expect, devices } = require('@playwright/test')
const { register, asUser, organizerToken } = require('../helpers')

// Нижний лист чата и модальные окна на телефоне (этап 3.6): блокировка прокрутки страницы, свайп вниз, закрытие по крестику,
// поле ввода над экранной клавиатурой, поворот экрана. Режим эмуляции Chromium (WebKit/iPhone в облаке недоступен),
// клавиатура имитируется подменой visualViewport: на реальном телефоне это нужно проверить вручную.
const PHONE = { ...devices['Pixel 7'] }
delete PHONE.defaultBrowserType
test.use({ ...PHONE })

async function openChat (page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Да, давай' }).click()
  const chat = page.getByRole('dialog', { name: 'Грид, помощник по выбору' })
  await expect(chat).toBeVisible()
  return chat
}

async function swipe (page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  const point = (y) => [{ x: from.x, y }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.y) })
  const steps = 8
  for (let i = 1; i <= steps; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(from.y + ((to.y - from.y) * i) / steps) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test.describe('нижний лист чата Грида', () => {
  test('страница под листом не прокручивается, лист закрывается крестиком и свайпом вниз', async ({ page }) => {
    const chat = await openChat(page)
    const lock = await page.evaluate(() => [getComputedStyle(document.documentElement).overflow, getComputedStyle(document.body).overflow])
    expect(lock).toEqual(['hidden', 'hidden'])
    const before = await page.evaluate(() => window.scrollY)
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => window.scrollY)).toBe(before)

    // высота листа: 85dvh
    const box = await chat.boundingBox()
    const vh = await page.evaluate(() => window.innerHeight)
    expect(Math.abs(box.height - vh * 0.85)).toBeLessThan(2)

    // крестик
    await chat.getByRole('button', { name: 'Закрыть чат' }).click()
    await expect(chat).toBeHidden()
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden')

    // свайп вниз по шапке
    const chat2 = await openChat(page)
    const head = await chat2.locator('.assistant__head').boundingBox()
    await swipe(page, { x: head.x + head.width / 2, y: head.y + 20 }, { x: head.x + head.width / 2, y: head.y + 220 })
    await expect(chat2).toBeHidden()

    // короткий жест лист не закрывает
    const chat3 = await openChat(page)
    const h3 = await chat3.locator('.assistant__head').boundingBox()
    await swipe(page, { x: h3.x + h3.width / 2, y: h3.y + 20 }, { x: h3.x + h3.width / 2, y: h3.y + 50 })
    await expect(chat3).toBeVisible()
  })

  test('поле ввода поднимается над экранной клавиатурой (имитация visualViewport)', async ({ page }) => {
    const chat = await openChat(page)
    const input = chat.getByLabel('Сообщение Гриду')
    await page.evaluate(() => {
      const vv = window.visualViewport
      const h = window.innerHeight - 300
      Object.defineProperty(vv, 'height', { get: () => h, configurable: true })
      vv.dispatchEvent(new Event('resize'))
    })
    await page.waitForTimeout(300)
    const vvh = await page.evaluate(() => window.visualViewport.height)
    const box = await input.boundingBox()
    expect(box.y + box.height).toBeLessThanOrEqual(vvh + 1)
    const sheet = await chat.boundingBox()
    expect(sheet.y).toBeGreaterThanOrEqual(0)
  })

  test('поворот экрана при открытом чате: лист остаётся на экране, поле ввода видно', async ({ page }) => {
    const chat = await openChat(page)
    await page.setViewportSize({ width: 915, height: 412 })
    await page.waitForTimeout(300)
    const box = await chat.boundingBox()
    const vp = page.viewportSize()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1)
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1)
    await expect(chat.getByLabel('Сообщение Гриду')).toBeInViewport()
    await page.setViewportSize({ width: 412, height: 915 })
    await expect(chat).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })
})

test.describe('модальное окно на телефоне', () => {
  test('страница под окном заблокирована, окно закрывается крестиком, кнопки помещаются', async ({ page, context }) => {
    await asUser(context, await organizerToken())
    await page.goto('/organizer')
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'Участники' }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden')
    const box = await dialog.locator('.modal__box').boundingBox()
    const vp = page.viewportSize()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1)
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1)
    const close = dialog.getByRole('button', { name: 'Закрыть' }).first()
    const cb = await close.boundingBox()
    expect(cb.width).toBeGreaterThanOrEqual(24)
    await close.click()
    await expect(dialog).toBeHidden()
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden')
  })
})

test.describe('якоря и липкая шапка', () => {
  test('переход по «К содержимому» не прячет начало страницы под шапкой', async ({ page, context }) => {
    const user = await register('Якорь Тест')
    await asUser(context, user.token)
    await page.goto('/events')
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => { location.hash = '#content' })
    await page.waitForTimeout(200)
    const top = await page.evaluate(() => document.getElementById('content').getBoundingClientRect().top)
    const headerBottom = await page.evaluate(() => document.querySelector('header.header').getBoundingClientRect().bottom)
    expect(top).toBeGreaterThanOrEqual(headerBottom - 1)
  })
})

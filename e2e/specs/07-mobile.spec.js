const { test, expect } = require('@playwright/test')
const { register, registerFor, asUser, organizerToken, adminToken, createEvent } = require('../helpers')
const fs = require('node:fs')
const path = require('node:path')

// Вёрстка на телефонах: нет горизонтальной прокрутки страницы, поля ввода не меньше 16 px
// (иначе iOS увеличивает страницу при фокусе), в meta viewport нет запрета масштабирования.
const WIDTHS = [360, 390]
const THEMES = ['light', 'dark']
const GUEST = ['/', '/events', '/about', '/login', '/register', '/forgot-password', '/reset-password?token=x', '/net-takoj-stranicy']
const USER = ['/profile', '/profile/waitlist', '/profile/favorites', '/profile/reminders', '/profile/settings', '/notifications']
const ORGANIZER = ['/organizer', '/organizer/events/new']
const ADMIN = ['/admin', '/admin/events', '/admin/categories', '/admin/users']

let ids = {}
const tokens = {}

test.beforeAll(async () => {
  tokens.organizer = await organizerToken()
  tokens.admin = await adminToken()
  const member = await register('Мобильный Тест')
  tokens.user = member.token
  const ev = await createEvent(tokens.organizer, { title: 'Мобильный тест: очень длинное название мероприятия для проверки переноса слов' })
  const reg = await registerFor(member.token, ev.id)
  ids = { event: ev.id, ticket: reg.id }
})

async function viewport (page) {
  return page.evaluate(() => document.querySelector('meta[name=viewport]')?.content || '')
}

async function check (page, url) {
  await page.goto(url)
  await page.waitForLoadState('networkidle')
  const m = await page.evaluate(() => ({
    // элементы, выходящие за правый край: помогают найти причину, если проверка ниже упадёт
    wide: [...document.querySelectorAll('body *')]
      .filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
      .slice(0, 6)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).slice(0, 40)} ${Math.round(el.getBoundingClientRect().right)}`),
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    small: [...document.querySelectorAll('input, select, textarea')]
      .filter((el) => el.type !== 'hidden' && el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden')
      .map((el) => ({ el: `${el.tagName.toLowerCase()}${el.type ? `[${el.type}]` : ''}${el.name ? `#${el.name}` : ''}`, size: parseFloat(window.getComputedStyle(el).fontSize) }))
      .filter((x) => x.size < 16),
  }))
  expect(m.scrollWidth, `${url}: горизонтальная прокрутка, шире окна: ${m.wide.join('; ')}`).toBeLessThanOrEqual(m.clientWidth)
  expect(m.small, `${url}: поля мельче 16 px`).toEqual([])
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`телефон ${width} px, тема ${theme}: без прокрутки вбок и без масштабирования`, async ({ browser }) => {
      const roles = [
        ['guest', null, [...GUEST, `/events/${ids.event}`]],
        ['user', tokens.user, [...USER, `/tickets/${ids.ticket}`, `/events/${ids.event}`]],
        ['organizer', tokens.organizer, [...ORGANIZER, `/organizer/events/${ids.event}/edit`, `/organizer/events/${ids.event}/scanner`]],
        ['admin', tokens.admin, ADMIN],
      ]
      for (const [, token, routes] of roles) {
        const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
        await ctx.addInitScript((t) => localStorage.setItem('eventhub:theme', t), theme)
        if (token) await asUser(ctx, token)
        const page = await ctx.newPage()
        for (const url of routes) await check(page, url)
        const vp = await viewport(page)
        expect(vp).not.toMatch(/maximum-scale|user-scalable/i)
        await ctx.close()
      }
    })
  }
}

test('meta viewport без запрета масштабирования', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../../client/index.html'), 'utf8')
  const meta = html.match(/<meta name="viewport" content="([^"]*)"/)?.[1] || ''
  expect(meta).toContain('width=device-width')
  expect(meta).toContain('viewport-fit=cover')
  expect(meta).not.toMatch(/maximum-scale|user-scalable/i)
})

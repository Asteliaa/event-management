/* global document, window, getComputedStyle */
const { test, expect } = require('@playwright/test')
const { register, registerFor, asUser, organizerToken, adminToken, createEvent, api, auth } = require('../helpers')
const fs = require('node:fs')
const path = require('node:path')

// Адаптивность всего сайта на телефонах и планшете (этап 3.6 задания про помощника Грид).
// Падает при любой горизонтальной прокрутке страницы и при запрете масштабирования в meta viewport.
// Остальные проверки (элементы шире экрана, текст вне контейнера, поля мельче 16 px, мелкие цели нажатия)
// тоже считаются ошибкой, а размеры 24–44 px попадают в отчёт как замечания (WCAG 2.5.8: минимум 24×24).
// Скриншоты: docs/screenshots/responsive/ (по умолчанию для 360 px, 320 px светлой, 768 px светлой и альбомной ориентации,
// все размеры – E2E_RESPONSIVE_SHOTS=all). Сводка по экранам и ширинам: e2e/test-results/responsive-report.json.
const SIZES = [
  { name: '320', width: 320, height: 640 },
  { name: '360', width: 360, height: 780 },
  { name: '375', width: 375, height: 812 },
  { name: '390', width: 390, height: 844 },
  { name: '412', width: 412, height: 915 },
  { name: '768', width: 768, height: 1024 },
  { name: '667x375', width: 667, height: 375 },
]
const THEMES = ['light', 'dark']
const SHOTS_DIR = path.join(__dirname, '../../docs/screenshots/responsive')
const REPORT = path.join(__dirname, '../test-results/responsive-report.json')
const ALL_SHOTS = process.env.E2E_RESPONSIVE_SHOTS === 'all'
const ONLY = process.env.E2E_RESPONSIVE_ONLY ? process.env.E2E_RESPONSIVE_ONLY.split(',') : null

const tokens = {}
let ids = {}
const report = []

test.beforeAll(async () => {
  tokens.organizer = await organizerToken()
  tokens.admin = await adminToken()
  const member = await register('Мобильный Тест')
  tokens.user = member.token
  const ev = await createEvent(tokens.organizer, {
    title: 'Адаптивность: очень длинное название мероприятия для проверки переноса слов и длинных-длинных-слов',
    capacity: 50,
  })
  const reg = await registerFor(member.token, ev.id)
  ids = { event: ev.id, ticket: reg.id }
  // деактивированный пользователь: в списке админки у него длинная подпись статуса («Деактивирован администратором»)
  const blocked = await register('Деактивированный Тест')
  const ctx = await api()
  const res = await ctx.post(`/api/v1/admin/users/${blocked.user.id}/deactivate`, { headers: auth(tokens.admin) })
  if (!res.ok()) throw new Error(`deactivate ${res.status()}`)
})

async function askGrid (page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Да, давай' }).click()
  const chat = page.getByRole('dialog', { name: 'Грид, помощник по выбору' })
  await expect(chat).toBeVisible()
  return chat
}

// slug, роль, путь или сценарий подготовки страницы
const screens = () => [
  ['home', 'guest', '/'],
  ['catalog', 'guest', '/events'],
  ['event', 'guest', `/events/${ids.event}`],
  ['login', 'guest', '/login'],
  ['register', 'guest', '/register'],
  ['forgot-password', 'guest', '/forgot-password'],
  ['reset-password', 'guest', '/reset-password?token=x'],
  ['about', 'guest', '/about'],
  ['not-found', 'guest', '/net-takoj-stranicy'],
  ['profile', 'user', '/profile'],
  ['profile-waitlist', 'user', '/profile/waitlist'],
  ['profile-favorites', 'user', '/profile/favorites'],
  ['profile-reminders', 'user', '/profile/reminders'],
  ['profile-settings', 'user', '/profile/settings'],
  ['notifications', 'user', '/notifications'],
  ['ticket', 'user', `/tickets/${ids.ticket}`],
  ['event-registered', 'user', `/events/${ids.event}`],
  ['organizer', 'organizer', '/organizer'],
  ['organizer-event-new', 'organizer', '/organizer/events/new'],
  ['organizer-event-edit', 'organizer', `/organizer/events/${ids.event}/edit`],
  ['organizer-participants', 'organizer', async (page) => {
    await page.goto('/organizer')
    await page.getByRole('button', { name: 'Участники' }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.waitForLoadState('networkidle')
  }],
  ['organizer-scanner', 'organizer', `/organizer/events/${ids.event}/scanner`],
  ['admin', 'admin', '/admin'],
  ['admin-events', 'admin', '/admin/events'],
  ['admin-categories', 'admin', '/admin/categories'],
  ['admin-users', 'admin', '/admin/users'],
  ['grid-chat-open', 'guest', async (page) => { await askGrid(page) }],
  ['grid-chat-cards', 'guest', async (page) => {
    const chat = await askGrid(page)
    await chat.getByLabel('Сообщение Гриду').fill('мероприятия в Минске')
    await chat.getByRole('button', { name: 'Отправить' }).click()
    await expect(chat.locator('a.assistant-card').first()).toBeVisible({ timeout: 15_000 })
  }],
]

// Метрики считаются в странице; тут же ищем причину, чтобы в отчёте был селектор, а не только число
function measure () {
  const vw = document.documentElement.clientWidth
  const sel = (el) => {
    const cls = String(el.className?.baseVal ?? el.className ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}`
  }
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  const insideScroller = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX
      if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true
    }
    return false
  }
  const all = [...document.querySelectorAll('body *')].filter(shown)
  const wide = all
    .filter((el) => !insideScroller(el) && el.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(el).position !== 'fixed')
    .map(sel)
  // текст вылезает из своего контейнера: содержимое шире блока, а прокрутка и обрезка не заданы
  const overflowText = all
    .filter((el) => {
      const cs = getComputedStyle(el)
      return cs.display !== 'inline' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 &&
        cs.overflowX === 'visible' && el.tagName !== 'svg' && !el.closest('svg') && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    })
    .map(sel)
  const smallInputs = all
    .filter((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !['hidden', 'checkbox', 'radio', 'file'].includes(el.type) && parseFloat(getComputedStyle(el).fontSize) < 16)
    .map((el) => `${sel(el)} ${getComputedStyle(el).fontSize}`)
  const targets = all.filter((el) => el.matches('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], summary') &&
    !(el.tagName === 'A' && getComputedStyle(el).display === 'inline') && !el.disabled)
  const tiny = []
  const small = []
  for (const el of targets) {
    const r = el.getBoundingClientRect()
    if (el.type === 'checkbox' || el.type === 'radio') {
      const l = el.closest('label')
      if (l) { const lr = l.getBoundingClientRect(); if (lr.width >= 24 && lr.height >= 24) continue }
    }
    if (r.width < 24 || r.height < 24) tiny.push(`${sel(el)} ${Math.round(r.width)}×${Math.round(r.height)}`)
    else if (r.width < 44 || r.height < 44) small.push(sel(el))
  }
  return {
    vw,
    scrollWidth: document.documentElement.scrollWidth,
    wide: [...new Set(wide)].slice(0, 8),
    overflowText: [...new Set(overflowText)].slice(0, 8),
    smallInputs: [...new Set(smallInputs)].slice(0, 8),
    tiny: [...new Set(tiny)].slice(0, 12),
    belowRecommended: new Set(small).size,
  }
}

async function open (page, target) {
  if (typeof target === 'function') await target(page)
  else {
    await page.goto(target)
    await page.waitForLoadState('networkidle')
  }
  await page.waitForTimeout(250)
}

for (const size of SIZES) {
  for (const theme of THEMES) {
    test(`экраны на ${size.name}, тема ${theme}: нет прокрутки вбок, текст и цели нажатия в норме`, async ({ browser }) => {
      test.setTimeout(240_000)
      fs.mkdirSync(SHOTS_DIR, { recursive: true })
      const failures = []
      const contexts = {}
      try {
        for (const [slug, role, target] of screens()) {
          if (ONLY && !ONLY.includes(slug)) continue
          if (!contexts[role]) {
            const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
            await ctx.addInitScript((t) => localStorage.setItem('eventhub:theme', t), theme)
            if (tokens[role]) await asUser(ctx, tokens[role])
            contexts[role] = await ctx.newPage()
          }
          const page = contexts[role]
          await open(page, target)
          const m = await page.evaluate(measure)
          const bad = []
          if (m.scrollWidth > m.vw) bad.push(`горизонтальная прокрутка (${m.scrollWidth} > ${m.vw}), шире экрана: ${m.wide.join('; ') || 'не найдено'}`)
          else if (m.wide.length) bad.push(`элементы шире экрана: ${m.wide.join('; ')}`)
          if (m.overflowText.length) bad.push(`текст вне контейнера: ${m.overflowText.join('; ')}`)
          if (m.smallInputs.length) bad.push(`поля мельче 16 px: ${m.smallInputs.join('; ')}`)
          if (m.tiny.length) bad.push(`цели нажатия меньше 24×24: ${m.tiny.join('; ')}`)
          report.push({ screen: slug, size: size.name, theme, ok: bad.length === 0, scrollX: m.scrollWidth > m.vw, issues: bad, belowRecommended: m.belowRecommended })
          if (bad.length) failures.push(`${slug}: ${bad.join(' | ')}`)
          const wanted = ALL_SHOTS || (size.name === '360') || (theme === 'light' && ['320', '768', '667x375'].includes(size.name))
          if (wanted) await page.screenshot({ path: path.join(SHOTS_DIR, `${slug}-${theme}-${size.name}.png`), fullPage: true })
        }
      } finally {
        for (const p of Object.values(contexts)) await p.context().close()
        fs.mkdirSync(path.dirname(REPORT), { recursive: true })
        const prev = fs.existsSync(REPORT) ? JSON.parse(fs.readFileSync(REPORT, 'utf8')).filter((r) => !(r.size === size.name && r.theme === theme)) : []
        fs.writeFileSync(REPORT, JSON.stringify([...prev, ...report.filter((r) => r.size === size.name && r.theme === theme)], null, 1))
      }
      expect(failures, failures.join('\n')).toEqual([])
    })
  }
}

test('meta viewport без запрета масштабирования', async ({ page }) => {
  await page.goto('/')
  const content = await page.evaluate(() => document.querySelector('meta[name=viewport]')?.content || '')
  expect(content).toContain('width=device-width')
  expect(content).not.toMatch(/maximum-scale|user-scalable/i)
})

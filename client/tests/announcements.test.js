// Объявления (К3): текст уведомления, переход к объявлению, черновик формы и безопасные ссылки (node --test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeHref } from '../src/utils/safeHref.js'
import { notificationHref, notificationText } from '../src/utils/notifications.js'
import { anchorFromHash, canWrite, toBody, validateDraft, emptyDraft } from '../src/utils/announcements.js'

test('уведомление: только название мероприятия, без текста объявления; ведет к объявлению', () => {
  const n = { type: 'announcement', event: { id: '7', title: 'Разбор резюме' }, payload: { announcement: '42', kind: 'materials' } }
  assert.equal(notificationText(n), 'Новое объявление в мероприятии «Разбор резюме»')
  assert.equal(notificationHref(n), '/events/7#announcement-42')
  assert.equal(notificationHref({ type: 'reminder', event: { id: '7' } }), '/events/7')
  assert.equal(notificationHref({ type: 'announcement' }), '/notifications')
})

test('якорь объявления и безопасные ссылки', () => {
  assert.equal(anchorFromHash('#announcement-42'), '42')
  assert.equal(anchorFromHash('#announcement-42x'), null)
  assert.equal(anchorFromHash(''), null)
  assert.equal(safeHref('https://docs.example.com/a'), 'https://docs.example.com/a')
  assert.equal(safeHref('javascript:alert(1)'), null)
  assert.equal(safeHref('http://example.com'), null)
  assert.equal(safeHref('JaVaScRiPt:alert(1)'), null)
  assert.equal(safeHref(' javascript:alert(1)'), null)
  assert.equal(safeHref('data:text/html,<script>1</script>'), null)
  assert.equal(safeHref('https://exa mple.com'), null)
  assert.equal(safeHref(null), null)
  assert.equal(safeHref(' HTTPS://example.com/a '), 'HTTPS://example.com/a')
})

test('тело запроса: материалы – только участникам, при правке тип и аудитория не передаются', () => {
  const draft = {
    ...emptyDraft(),
    kind: 'materials',
    audience: 'participants_and_waiting',
    title: ' Слайды ',
    body: ' Текст ',
    links: [{ url: ' https://a.example.com ', label: ' A ' }]
  }
  assert.deepEqual(toBody(draft), { kind: 'materials', audience: 'participants', title: 'Слайды', body: 'Текст', links: [{ url: 'https://a.example.com', label: 'A' }] })
  assert.deepEqual(Object.keys(toBody(draft, { editing: true })), ['title', 'body', 'links'])
})

test('проверка черновика до отправки', () => {
  assert.deepEqual(validateDraft({ ...emptyDraft(), title: 'Ок', body: '' }), { title: 'Заголовок не короче 3 символов', body: 'Напишите текст объявления' })
  const errors = validateDraft({ ...emptyDraft(), kind: 'materials', title: 'Слайды', body: 'x', links: [{ url: 'http://a', label: '' }] })
  assert.deepEqual(Object.keys(errors), ['links.0.url', 'links.0.label'])
  assert.equal(validateDraft({ ...emptyDraft(), kind: 'materials', title: 'Слайды', body: 'x' }).links, 'К материалам добавьте хотя бы одну ссылку')
})

test('окно публикации: опубликовано и не больше 30 дней после окончания', () => {
  const now = Date.parse('2026-11-15T12:00:00Z')
  assert.equal(canWrite({ status: 'published', endsAt: '2026-10-20T12:00:00Z' }, now), true)
  assert.equal(canWrite({ status: 'published', endsAt: '2026-10-10T12:00:00Z' }, now), false)
  assert.equal(canWrite({ status: 'cancelled', endsAt: '2026-11-20T12:00:00Z' }, now), false)
  assert.equal(canWrite({ status: 'draft', endsAt: '2026-11-20T12:00:00Z' }, now), false)
})

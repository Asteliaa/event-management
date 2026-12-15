#!/usr/bin/env node
// Оценка помощника Грид: правила против языковой модели на tests/assistant/eval.json (40 случаев).
// Запускается только вручную, в CI не входит: npm run assistant:eval
//   Правила работают всегда. Модель – если заданы AI_API_KEY и AI_MODEL (и при необходимости AI_BASE_URL, AI_JSON_MODE);
//   без ключа режим модели помечается «не запускалось, нужен ключ». Ключ нигде не печатается и не сохраняется.
// Проверяется шаг 1 (понять запрос): действие и фильтры. Поиск по БД и шаг 2 (ответ) в оценке не участвуют.
// Результат: таблица в docs/state/test-runs/<дата>_assistant_eval.txt (--out <файл> задает другой путь, --no-write только печатает).
const fs = require('node:fs')
const path = require('node:path')
const rules = require('../src/assistant/rules')
const time = require('../src/assistant/time')
const { understandWithLlm } = require('../src/assistant/service')
const llmClient = require('../src/assistant/llmClient')

// Контекст как в демо-данных: категории из seed и города для проверки падежей и опечаток
const NOW = new Date('2026-12-09T10:00:00Z') // среда, 9 декабря 2026, 11:00 по Варшаве
const TZ = 'Europe/Warsaw'
const CATEGORIES = [
  { id: '1', name: 'IT и разработка', eventsCount: 5 },
  { id: '2', name: 'Бизнес и стартапы', eventsCount: 2 },
  { id: '3', name: 'Дизайн', eventsCount: 3 },
  { id: '4', name: 'Наука и образование', eventsCount: 1 },
  { id: '5', name: 'Карьера', eventsCount: 4 }
]
const CITIES = ['Брест', 'Варшава', 'Гродно', 'Минск']
const ctx = { now: NOW, tz: TZ, categories: CATEGORIES, cities: CITIES }

// Эталонные календарные дни для ключа dates (в поясе пользователя)
const DAYS = {
  today: ['2026-12-09', '2026-12-09'],
  tomorrow: ['2026-12-10', '2026-12-10'],
  weekend: ['2026-12-12', '2026-12-13'],
  week: ['2026-12-09', '2026-12-13'],
  nextweek: ['2026-12-14', '2026-12-20']
}
const GROUPS = [
  ['simple', 'простые'],
  ['synonyms_typos', 'синонимы и опечатки'],
  ['vague', 'размытые'],
  ['multi_turn', 'многоходовые'],
  ['offtopic', 'не по теме']
]
// timeTo выставляют только правила («утром»), модели он не нужен: в сравнении не участвует
const IGNORED = new Set(['timeTo'])

const day = (iso) => (iso ? time.isoDate(new Date(iso), TZ) : undefined)

// Совпали ли фильтры: все ожидаемые поля есть и нет лишних
const filtersMatch = (expected, actual) => {
  const exp = { ...expected }
  const act = Object.fromEntries(Object.entries(actual || {}).filter(([k]) => !IGNORED.has(k)))
  if (exp.dates) {
    const [from, to] = DAYS[exp.dates]
    if (day(act.dateFrom) !== from || day(act.dateTo) !== to) return false
    delete act.dateFrom
    delete act.dateTo
    delete exp.dates
  }
  if (exp.qContains) {
    if (!String(act.q || '').includes(exp.qContains)) return false
    delete act.q
    delete exp.qContains
  }
  const keys = new Set([...Object.keys(exp), ...Object.keys(act)])
  return [...keys].every((k) => exp[k] === act[k])
}

const evaluate = async (cases, understand, pauseMs) => {
  const results = []
  for (const item of cases) {
    const started = process.hrtime.bigint()
    let got
    let error = null
    try {
      got = await understand(item.messages)
    } catch (err) {
      error = err?.reason || 'invalid_output'
      got = { action: 'error' }
    }
    const ms = Number(process.hrtime.bigint() - started) / 1e6
    const actionOk = got.action === item.expect.action
    const filtersOk = item.expect.action === 'search' && actionOk && filtersMatch(item.expect.filters || {}, got.filters)
    results.push({ item, got, error, ms, actionOk, filtersOk })
    if (pauseMs) await new Promise((resolve) => setTimeout(resolve, pauseMs))
  }
  return results
}

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '–')
const fmtMs = (ms) => (ms < 10 ? ms.toFixed(2) : ms < 100 ? ms.toFixed(0) : Math.round(ms).toString())

const summarize = (results) => {
  const rows = GROUPS.map(([key, title]) => {
    const group = results.filter((r) => r.item.group === key)
    const searches = group.filter((r) => r.item.expect.action === 'search')
    return {
      title,
      n: group.length,
      action: group.filter((r) => r.actionOk).length,
      filtersTotal: searches.length,
      filters: searches.filter((r) => r.filtersOk).length,
      ms: group.reduce((s, r) => s + r.ms, 0) / (group.length || 1)
    }
  })
  const searches = results.filter((r) => r.item.expect.action === 'search')
  rows.push({
    title: 'ВСЕГО',
    n: results.length,
    action: results.filter((r) => r.actionOk).length,
    filtersTotal: searches.length,
    filters: searches.filter((r) => r.filtersOk).length,
    ms: results.reduce((s, r) => s + r.ms, 0) / (results.length || 1)
  })
  return rows
}

const table = (name, results) => {
  const lines = [`${name}`, 'Группа                  | Случаев | Точность действия | Точность фильтров | Средняя задержка, мс']
  lines.push('------------------------|---------|-------------------|-------------------|---------------------')
  for (const r of summarize(results)) {
    lines.push([
      r.title.padEnd(23),
      String(r.n).padStart(7),
      `${r.action}/${r.n} (${pct(r.action, r.n)})`.padStart(17),
      (r.filtersTotal ? `${r.filters}/${r.filtersTotal} (${pct(r.filters, r.filtersTotal)})` : '–').padStart(17),
      fmtMs(r.ms).padStart(19)
    ].join(' | '))
  }
  const failed = results.filter((r) => r.item.expect.action === 'search' ? !r.filtersOk : !r.actionOk)
  const errors = results.filter((r) => r.error).length
  if (errors) lines.push(`Ошибок вызова модели (сработал бы запасной режим): ${errors} из ${results.length}`)
  lines.push('', failed.length ? `Не совпало (${failed.length}):` : 'Не совпало: нет')
  for (const r of failed) {
    const last = r.item.messages.at(-1).text
    const got = r.error ? `ошибка: ${r.error}` : `${r.got.action}${r.got.filters ? ' ' + JSON.stringify(r.got.filters) : ''}`
    lines.push(`  #${String(r.item.id).padStart(2, '0')} «${last}»${r.item.messages.length > 1 ? ' (диалог)' : ''}`)
    lines.push(`      ожидалось: ${r.item.expect.action}${r.item.expect.filters ? ' ' + JSON.stringify(r.item.expect.filters) : ''}`)
    lines.push(`      получено:  ${got}`)
  }
  return lines.join('\n')
}

const main = async () => {
  const args = process.argv.slice(2)
  const outIdx = args.indexOf('--out')
  const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, '../tests/assistant/eval.json'), 'utf8'))

  const rulesResults = await evaluate(cases, async (messages) => rules.understand(messages, ctx), 0)
  const parts = [table('РЕЖИМ ПРАВИЛ (запасной, без модели)', rulesResults)]

  let modelNote
  if (llmClient.isConfigured()) {
    // бесплатный тариф Groq: 30 запросов в минуту, между случаями пауза
    const modelResults = await evaluate(cases, (messages) => understandWithLlm(llmClient, messages, ctx), 2300)
    parts.push(table(`РЕЖИМ МОДЕЛИ (AI_MODEL=${process.env.AI_MODEL})`, modelResults))
    modelNote = 'запускалось'
  } else {
    parts.push('РЕЖИМ МОДЕЛИ\nне запускалось, нужен ключ: задайте AI_API_KEY и AI_MODEL (значения из .env.example) и повторите npm run assistant:eval')
    modelNote = 'не запускалось, нужен ключ'
  }

  const header = [
    'Оценка помощника Грид: шаг 1 (понять запрос), правила против модели',
    `Случаев: ${cases.length} (простые 15, синонимы и опечатки 10, размытые 8, многоходовые 4, не по теме 3)`,
    'Условия: текущая дата зафиксирована (среда, 9 декабря 2026, 11:00, Europe/Warsaw), категории и города как в демо-данных.',
    'Точность действия: совпало действие (search / clarify / offtopic). Точность фильтров: доля случаев search, где все ожидаемые поля совпали и лишних нет',
    '(даты сравниваются по календарным дням в поясе пользователя; timeTo, который ставят только правила, не учитывается).',
    `Режим модели: ${modelNote}.`,
    ''
  ].join('\n')
  const text = `${header}\n${parts.join('\n\n')}\n`
  console.log(text)

  if (!args.includes('--no-write')) {
    const stamp = new Date().toISOString().slice(0, 10)
    const out = outIdx >= 0 ? args[outIdx + 1] : path.join(__dirname, `../docs/state/test-runs/${stamp}_assistant_eval.txt`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, text)
    console.log(`Сохранено: ${path.relative(process.cwd(), out)}`)
  }
}

main().catch((err) => {
  console.error('Сбой оценки:', err?.reason || err?.name || 'ошибка')
  process.exit(1)
})

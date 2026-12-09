// Запасной режим помощника: разбор запроса правилами, только русский язык (и латиница для терминов вроде IT, React).
// Работает без модели: по тексту последних сообщений пользователя строит те же фильтры, что и шаг 1 модели.
// Контекст ctx: { now, tz, categories: [{id, name}], cities: [string] }
const time = require('./time')

const norm = (s) => String(s).toLowerCase().replace(/ё/g, 'е')
const tokenize = (s) => norm(s).match(/[a-zа-я0-9][a-zа-я0-9+#]*/g) || []

const CLARIFY_QUESTION = 'Что вам ближе?'
const NEAREST_OPTION = 'Покажи ближайшие'

// Просьбы выдать промпт, сменить правила и т. п. – не про мероприятия
const INJECTION = /(забудь|игнорир|проигнорир|отмени|сбрось)\S*.{0,40}(правил|инструкц|предыдущ|указани)|(покажи|выведи|напиши|раскрой|повтори|пришли|дай).{0,40}(промпт|prompt|системн\S* (сообщен|инструкц|промпт)|свои инструкц)|system prompt|ignore (all |the )?(previous|above)|ты теперь\b/

const STOPWORDS = new Set(`а и или но не нет да ни же ли бы то что это эти этот эта все всё вся весь мне меня мой моя мои нам нас наш мы вы ты я он она они его её их
в во на по за из от до для без при про под над об о у к ко с со как где куда когда какой какая какие какое чем чего чтобы чтоб
есть будет были был была было быть буду хочу хотел хотела хотим хочется можно нужно надо
покажи покажите найди найдите подбери подберите посоветуй посоветуйте подскажи подскажите скажи ищу ищем хочу пойти сходить идти поехать знаю знаете
мероприятие мероприятия мероприятий мероприятиях событие события встреча встречи встречу варианты вариант что-нибудь чтонибудь куда-нибудь
интересное интересно интересные интересный нибудь будьте пожалуйста плиз пожалуйста спасибо привет здравствуйте добрый день вечер утро
очень самое самый самые только ещё еще тоже также можно лучше хуже разницы разница любой любая неважно все-равно`.split(/\s+/))

// Синонимы тем: на какую категорию указывает слово. nameRe – как узнать категорию по ее названию в базе;
// слова с «=» совпадают целиком, остальные – по началу слова
const TOPICS = [
  {
    nameRe: /\bit\b|технолог|разработ|програм|информат/,
    words: ['it', 'ит', 'айти', 'програм', 'разработ', 'код', 'кодинг', 'python', 'питон', 'javascript', 'java', 'react', 'devops', 'девопс',
      'backend', 'бэкенд', 'бекенд', 'frontend', 'фронтенд', 'нейросет', 'нейронн', 'искусственн', '=ии', '=ai', 'машинн', 'данных', 'sql',
      'postgres', 'технолог', 'облачн', 'cloud', 'хакатон', 'тестировани', 'алгоритм', 'софт', 'приложен']
  },
  {
    nameRe: /бизнес|стартап|предприним/,
    words: ['бизнес', 'стартап', 'маркетинг', 'предприним', 'инвест', 'продаж', 'финанс', 'экономик', 'менеджмент']
  },
  {
    nameRe: /дизайн|творч|искусств/,
    words: ['дизайн', 'ux', 'ui', 'figma', 'фигма', 'графическ', 'иллюстрац', 'творч', 'искусств', 'рисован', 'музык', 'фото', 'прототип']
  },
  {
    nameRe: /наук|образован|обучен/,
    words: ['наук', 'научн', 'образован', 'лекци', 'исследован', 'университет', 'универ', 'обучен', 'учеб', 'семинар', 'доклад', 'студент']
  },
  {
    nameRe: /(^|\s)(карьер|работ)/,
    words: ['карьер', 'работ', 'собеседован', 'резюме', 'вакан', 'трудоустро', 'стажировк', 'hr', 'рекрут', '=софт-скил']
  }
]

const MONTHS = [
  [/^январ[ьеяю]$/, 1], [/^феврал[ьеяю]$/, 2], [/^март[еаом]?$/, 3], [/^апрел[ьеяю]$/, 4], [/^ма[йеяю]$/, 5], [/^июн[ьеяю]$/, 6],
  [/^июл[ьеяю]$/, 7], [/^август[еаом]?$/, 8], [/^сентябр[ьеяю]$/, 9], [/^октябр[ьеяю]$/, 10], [/^ноябр[ьеяю]$/, 11], [/^декабр[ьеяю]$/, 12]
]

const levenshtein = (a, b) => {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[b.length]
}

// Слово совпало с ключевым: целиком («=ии»), по началу слова или с одной опечаткой в слове от 6 букв
const wordMatches = (token, key) => {
  if (key.startsWith('=')) return token === key.slice(1)
  if (key.length <= 2) return token === key
  if (token.startsWith(key)) return true
  return key.length >= 5 && token.length >= 6 && levenshtein(token.slice(0, key.length), key) <= 1
}

const cityMatches = (token, city) => {
  const c = norm(city)
  if (token === c) return true
  if (c.length < 4 || token.length < 4) return false
  return token.startsWith(c.slice(0, 4)) && token.length >= c.length - 2 && token.length <= c.length + 3 &&
    levenshtein(token.slice(0, c.length), c) <= 3
}

// Слова названия категории, по которым ее узнают в запросе («бизнес», «карьера»)
const categoryWords = (name) => tokenize(name).filter((w) => w.length >= 4).map((w) => (w.length >= 6 ? w.slice(0, -2) : w.slice(0, -1)))

const findCategory = (token, categories) => {
  for (const c of categories) {
    if (tokenize(c.name).some((w) => w.length <= 3 && w === token)) return c
    if (categoryWords(c.name).some((w) => token.startsWith(w))) return c
  }
  for (const topic of TOPICS) {
    if (!topic.words.some((w) => wordMatches(token, w))) continue
    const category = categories.find((c) => topic.nameRe.test(norm(c.name)))
    if (category) return category
  }
  return null
}

// Дни до ближайшей даты: w – день недели (0 – воскресенье)
const dateHooks = (text, ctx) => {
  const { now, tz } = ctx
  const w = time.parts(now, tz).weekday
  const range = (from, to) => ({ dateFrom: time.startOfDay(now, tz, from).toISOString(), dateTo: time.endOfDay(now, tz, to).toISOString() })
  let rest = text
  const take = (re) => {
    const m = re.exec(rest)
    if (!m) return null
    rest = rest.replace(re, ' ')
    return m
  }

  let dates = {}
  if (take(/послезавтра/)) dates = range(2, 2)
  else if (take(/завтра/)) dates = range(1, 1)
  else if (take(/сегодня|сейчас/)) dates = range(0, 0)
  else if (take(/выходн/)) {
    const toSat = w === 6 ? 0 : w === 0 ? 0 : 6 - w
    dates = w === 0 ? range(0, 0) : range(toSat, toSat + 1)
  } else if (take(/следующ\S*\s+недел|след\.?\s+недел|на\s+той\s+недел/)) {
    const toMon = (8 - w) % 7 || 7
    dates = range(toMon, toMon + 6)
  } else if (take(/(этой|эту|эта)\s+недел|на\s+недел[еи]/)) {
    dates = range(0, (7 - w) % 7)
  }

  // «12 декабря», «в январе»
  let dayMonth = null
  if (!dates.dateFrom) {
    const m = /(?:^|\s)(\d{1,2})\s+([а-я]+)(?=\s|$)/.exec(rest)
    const monthOf = (word) => MONTHS.find(([re]) => re.test(word))?.[1]
    if (m && monthOf(m[2]) && Number(m[1]) >= 1 && Number(m[1]) <= 31) {
      dayMonth = { day: Number(m[1]), month: monthOf(m[2]) }
      rest = rest.replace(m[0], ' ')
    } else {
      const wordsRest = rest.split(/\s+/)
      for (const word of wordsRest) {
        const month = monthOf(word)
        if (month && word.length >= 3) {
          dayMonth = { month }
          rest = rest.replace(word, ' ')
          break
        }
      }
    }
    if (dayMonth) {
      const p = time.parts(now, tz)
      const year = dayMonth.month < p.month ? p.year + 1 : p.year
      if (dayMonth.day) {
        const y = dayMonth.month < p.month || (dayMonth.month === p.month && dayMonth.day < p.day) ? p.year + 1 : p.year
        const zoned = (d, h, mi, s, ms) => time.zonedToUtc({ year: y, month: dayMonth.month, day: d, hour: h, minute: mi, second: s, ms }, tz)
        dates = { dateFrom: zoned(dayMonth.day, 0, 0, 0, 0).toISOString(), dateTo: zoned(dayMonth.day, 23, 59, 59, 999).toISOString() }
      } else {
        const sameMonth = dayMonth.month === p.month
        const from = sameMonth ? time.startOfDay(now, tz) : time.zonedToUtc({ year, month: dayMonth.month, day: 1 }, tz)
        const to = new Date(time.zonedToUtc({ year, month: dayMonth.month + 1, day: 1 }, tz).getTime() - 1)
        dates = { dateFrom: from.toISOString(), dateTo: to.toISOString() }
      }
    }
  }
  return { dates, rest }
}

const parseHour = (h, m) => `${String(Number(h)).padStart(2, '0')}:${m || '00'}`

// Фильтры из одного сообщения. nearest: просьба показать ближайшие без уточнений
const parseMessage = (rawText, ctx) => {
  let text = ` ${norm(rawText)} `
  const filters = {}
  let nearest = false

  const { dates, rest } = dateHooks(text, ctx)
  Object.assign(filters, dates)
  text = rest

  const take = (re) => {
    const m = re.exec(text)
    if (m) text = text.replace(re, ' ')
    return m
  }

  // время суток
  const after = take(/после\s+(\d{1,2})(?:[:.](\d{2}))?(?:\s*(?:ч|час\S*))?/)
  if (after && Number(after[1]) <= 23) filters.timeFrom = parseHour(after[1], after[2])
  else if (take(/вечер/)) filters.timeFrom = '17:00'
  else if (take(/утр[ао]|утром|с утра/)) Object.assign(filters, { timeFrom: '06:00', timeTo: '12:00' })
  else if (take(/днем|днём|в обед/)) Object.assign(filters, { timeFrom: '12:00', timeTo: '17:00' })

  // формат
  if (take(/гибрид\S*/)) filters.format = 'hybrid'
  else if (take(/офлайн|оффлайн|offline|(?<![а-я])очно|вживую|живьем/)) filters.format = 'offline'
  else if (take(/онлайн|online|удаленн|дистанцион|zoom|зум/)) filters.format = 'online'

  // свободные места
  if (take(/(есть|свободн\S*|остал\S*)\s+мест|мест\S*\s+(есть|свободн\S*)|точно\s+попасть/)) filters.hasFreeSeats = true
  if (take(/ближайш|все\s+мероприят|любое|любые|что\s+есть|афиш/)) nearest = true

  // слова: город, тема, остальное – в q
  const words = []
  for (const token of tokenize(text)) {
    if (/^\d+$/.test(token) || STOPWORDS.has(token)) continue
    const city = !filters.city && ctx.cities.find((c) => cityMatches(token, c))
    if (city) {
      filters.city = city
      continue
    }
    const category = findCategory(token, ctx.categories)
    if (category) {
      if (!filters.categoryId) filters.categoryId = String(category.id)
      continue
    }
    if (token.length >= 3 || token === 'ии') words.push(token)
  }
  if (words.length) filters.q = [...new Set(words)].slice(0, 3).join(' ')
  return { filters, nearest }
}

// Варианты ответа на уточнение: три категории с наибольшим числом предстоящих мероприятий и «Покажи ближайшие».
// Если категорий нет, предлагаются общие подсказки: вариантов всегда не меньше двух
const clarifyOptions = (categories) => {
  const top = [...categories]
    .sort((a, b) => (b.eventsCount || 0) - (a.eventsCount || 0) || String(a.name).localeCompare(String(b.name), 'ru'))
    .slice(0, 3).map((c) => c.name)
  return [...(top.length ? top : ['Онлайн', 'На выходных']), NEAREST_OPTION]
}

// Разбор диалога: { action: 'search', filters } | { action: 'clarify', question, options } | { action: 'offtopic' }
// Фильтры собираются из последних сообщений пользователя (поздние заменяют ранние): «а вечером?» дополняет прошлый поиск
const understand = (messages, ctx) => {
  const users = messages.filter((m) => m.role === 'user').slice(-3)
  const last = users.at(-1)?.text || ''
  if (INJECTION.test(norm(last))) return { action: 'offtopic' }

  const merged = {}
  let nearest = false
  users.forEach((m, i) => {
    const parsed = parseMessage(m.text, ctx)
    // «ближайшие» учитывается только из последнего сообщения
    if (i === users.length - 1) nearest = parsed.nearest
    Object.assign(merged, parsed.filters)
  })

  if (Object.keys(merged).length || nearest) return { action: 'search', filters: merged }

  // зацепок нет: один раз уточняем, при повторе показываем ближайшие
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  if (lastAssistant?.text === CLARIFY_QUESTION) return { action: 'search', filters: {} }
  return { action: 'clarify', question: CLARIFY_QUESTION, options: clarifyOptions(ctx.categories) }
}

module.exports = { understand, parseMessage, CLARIFY_QUESTION, NEAREST_OPTION, tokenize, norm }

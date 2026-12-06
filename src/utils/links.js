// Ссылки в объявлениях (К3): проверка и нормализация до сохранения, сравнение с закрытой ссылкой подключения.
// Только разбор строки (WHATWG URL) – без DNS-запросов и обращений к сайтам.

const { isHttpsUrl } = require('../validators/common')

const URL_MAX = 500

// Управляющие символы, невидимые символы и символы смены направления текста (bidi): в адресе – признак
// неоднозначного ввода, в тексте объявления – запрещены (кроме перевода строки и табуляции)
// eslint-disable-next-line no-control-regex -- намеренно: ищем именно управляющие символы
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/

const hasForbiddenChars = (text) => CONTROL.test(text) || INVISIBLE.test(text)

// Проверка https-адреса по разобранным компонентам. Возвращает { href, host } или { error }.
// Требования: явная схема https://, без userinfo, порт отсутствует или 443, hostname – доменное имя с точкой
// (не IP, не localhost), без процентных кодов и обратных слэшей в адресе сервера, без пробелов и невидимых символов
const normalizeHttpsUrl = (input) => {
  if (typeof input !== 'string') return { error: 'Адрес должен быть строкой' }
  const raw = input.trim()
  if (!raw) return { error: 'Укажите адрес' }
  if (raw.length > URL_MAX) return { error: `Адрес не длиннее ${URL_MAX} символов` }
  if (/\s/.test(raw) || hasForbiddenChars(raw) || raw.includes('\\')) {
    return { error: 'Неоднозначный адрес: пробелы, обратный слэш или невидимые символы' }
  }
  if (!isHttpsUrl(raw)) return { error: 'Разрешены только адреса https://' }
  // часть до первого /, ? или # – то, что пользователь написал как адрес сервера
  const authority = raw.slice(8).split(/[/?#]/)[0]
  if (authority.includes('@')) return { error: 'Адрес не должен содержать имя пользователя или пароль' }
  if (authority.includes('%')) return { error: 'Неоднозначный адрес сервера' }
  let url
  try {
    url = new URL(raw)
  } catch {
    return { error: 'Некорректный адрес' }
  }
  if (url.protocol !== 'https:') return { error: 'Разрешены только адреса https://' }
  if (url.username || url.password) return { error: 'Адрес не должен содержать имя пользователя или пароль' }
  if (url.port !== '') return { error: 'Нестандартный порт не допускается' }
  let host = url.hostname
  if (host.endsWith('.')) host = host.slice(0, -1)
  if (!host) return { error: 'В адресе нет имени сервера' }
  if (host.startsWith('[') || IPV4.test(host)) return { error: 'Укажите доменное имя, а не IP-адрес' }
  if (host === 'localhost' || !host.includes('.')) return { error: 'Укажите полное доменное имя' }
  if (!host.split('.').every((l) => LABEL.test(l))) return { error: 'Некорректное доменное имя' }
  // написанный сервер и разобранный должны совпадать (с точностью до регистра, IDN и точки в конце)
  const written = authority.replace(/:443$/, '').replace(/\.$/, '')
  let writtenHost
  try {
    writtenHost = new URL(`https://${written}`).hostname.replace(/\.$/, '')
  } catch {
    return { error: 'Неоднозначный адрес сервера' }
  }
  if (writtenHost !== host) return { error: 'Неоднозначный адрес сервера' }
  url.hostname = host
  if (url.href.length > URL_MAX) return { error: `Адрес не длиннее ${URL_MAX} символов` }
  return { href: url.href, host }
}

// Ключ страницы для сравнения с закрытой ссылкой: сервер без www. и путь без завершающего /.
// Запрос, фрагмент, порт и схема не учитываются: ссылка на ту же страницу с другими параметрами – та же страница
const pageKey = (value) => {
  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
  if (!host) return null
  const path = url.pathname.replace(/\/+$/, '') || ''
  return `${host}${path}`
}

// Все похожие на адрес фрагменты текста: со схемой и без нее (example.com/path)
const URL_LIKE = /(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]{2,}\.?(?::\d+)?(?:[/?#][^\s<>"'«»()]*)?/giu

// Упоминается ли в тексте закрытая страница (privateKey – ключ pageKey ссылки подключения)
const mentionsPage = (text, privateKey) => {
  if (!privateKey || !text) return false
  for (const match of text.matchAll(URL_LIKE)) {
    const candidate = match[0].replace(/[.,;:!?]+$/, '')
    if (pageKey(candidate) === privateKey) return true
  }
  return false
}

module.exports = { normalizeHttpsUrl, pageKey, mentionsPage, hasForbiddenChars, URL_MAX }

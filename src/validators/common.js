const { z } = require('zod')
const { isValidId } = require('../utils/id')

// Идентификатор записи: положительное целое (bigint) в виде строки, например "42"
const recordId = z.string().refine(isValidId, 'Некорректный идентификатор')
const idParam = z.object({ id: recordId })

const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12)
}

// Пароль: от 8 символов, хотя бы одна буква и одна цифра
const password = z.string()
  .min(8, 'Пароль не короче 8 символов')
  .max(72, 'Пароль не длиннее 72 символов')
  .regex(/[A-Za-zА-Яа-яЁё]/, 'Пароль должен содержать букву')
  .regex(/\d/, 'Пароль должен содержать цифру')

const email = z.string().trim().toLowerCase().email('Некорректный email')

// Ссылка из пользовательских данных (подключение, обложка): только https, до 2048 символов, без пробелов
// и управляющих символов. Схема сравнивается без учета регистра (после trim), javascript:, data:, http: отклоняются
const URL_LIMIT = 2048
// eslint-disable-next-line no-control-regex -- намеренно: ищем именно управляющие символы
const URL_FORBIDDEN = /[\s\u0000-\u001f\u007f-\u009f]/
const isHttpsUrl = (value) => {
  if (typeof value !== 'string' || value.length > URL_LIMIT || URL_FORBIDDEN.test(value)) return false
  if (!/^https:\/\//i.test(value)) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}
const httpsUrl = (message = 'Некорректная ссылка: нужен адрес https://') => z.string().trim().max(URL_LIMIT, `Ссылка не длиннее ${URL_LIMIT} символов`).refine(isHttpsUrl, message)

const booleanString = z.enum(['true', 'false']).transform((v) => v === 'true')

module.exports = { z, recordId, idParam, pageQuery, password, email, booleanString, httpsUrl, isHttpsUrl }

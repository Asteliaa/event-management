// Ссылка из пользовательских данных (подключение, обложка, объявления) годится для href/src,
// только если это https-адрес. Иначе null: клиент не делает из значения ссылку.
// Старые недопустимые значения в базе (javascript:, data:, http:) так и остаются текстом
export const safeHref = (url) => {
  if (typeof url !== 'string') return null
  const value = url.trim()
  // eslint-disable-next-line no-control-regex -- намеренно: ищем именно управляющие символы
  if (!/^https:\/\//i.test(value) || /[\s\u0000-\u001f\u007f-\u009f]/.test(value)) return null
  try {
    return new URL(value).protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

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

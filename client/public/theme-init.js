// Тема применяется до загрузки React, чтобы не было вспышки светлого фона.
// Отдельный файл, а не inline-скрипт в index.html: CSP SPA запрещает встроенные скрипты (client/nginx/default.conf.template)
try {
  // Ключ переименован в meetgrid:theme: значение прежнего ключа переносится один раз
  let t = localStorage.getItem('meetgrid:theme')
  const old = localStorage.getItem('eventhub:theme')
  if (old !== null) {
    if (t === null) { t = old; localStorage.setItem('meetgrid:theme', old) }
    localStorage.removeItem('eventhub:theme')
  }
  document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
} catch (e) {}

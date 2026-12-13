// Тема применяется до загрузки React, чтобы не было вспышки светлого фона.
// Отдельный файл, а не inline-скрипт в index.html: CSP SPA запрещает встроенные скрипты (client/nginx/default.conf.template)
try {
  const t = localStorage.getItem('eventhub:theme')
  document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
} catch (e) {}

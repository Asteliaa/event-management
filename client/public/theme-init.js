try {
  let t = localStorage.getItem('meetgrid:theme')
  const old = localStorage.getItem('eventhub:theme')
  if (old !== null) {
    if (t === null) { t = old; localStorage.setItem('meetgrid:theme', old) }
    localStorage.removeItem('eventhub:theme')
  }
  document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
} catch (e) {}

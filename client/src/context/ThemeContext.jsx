import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const ThemeContext = createContext(null)
const KEY = 'meetgrid:theme'
// Прежнее имя ключа (до переименования в MeetGrid): значение переносится один раз
const OLD_KEY = 'eventhub:theme'

// Тема: «system» (по умолчанию – системная настройка), «light» или «dark» (выбор в профиле, хранится в localStorage)
function savedMode () {
  try {
    let saved = localStorage.getItem(KEY)
    const old = localStorage.getItem(OLD_KEY)
    if (old !== null) {
      if (saved === null) { saved = old; localStorage.setItem(KEY, old) }
      localStorage.removeItem(OLD_KEY)
    }
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

const systemTheme = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

export function ThemeProvider ({ children }) {
  const [mode, setMode] = useState(savedMode)
  const [system, setSystem] = useState(systemTheme)
  const theme = mode === 'system' ? system : mode

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!query) return undefined
    const onChange = () => setSystem(query.matches ? 'dark' : 'light')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      if (mode === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode)
    } catch { /* хранилище недоступно: тема действует до перезагрузки */ }
  }, [theme, mode])

  const value = useMemo(() => ({ theme, mode, setMode }), [theme, mode])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components -- хук контекста лежит рядом с провайдером
export const useTheme = () => useContext(ThemeContext)

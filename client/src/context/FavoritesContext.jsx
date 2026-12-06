import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { authApi } from '../api/index.js'
import { useAuth } from './AuthContext.jsx'

const FavoritesContext = createContext({ ids: new Set(), toggle: async () => {}, enabled: false })

// Избранное пользователя: один запрос на сессию, сердечко на карточках переключает мероприятие
export function FavoritesProvider ({ children }) {
  const { isAuthenticated } = useAuth()
  const [ids, setIds] = useState(() => new Set())

  useEffect(() => {
    if (!isAuthenticated) return undefined
    let alive = true
    authApi.favorites().then((list) => alive && setIds(new Set(list.map((e) => e.id)))).catch(() => {})
    return () => {
      alive = false
      setIds(new Set())
    }
  }, [isAuthenticated])

  const toggle = useCallback(async (id) => {
    const had = ids.has(id)
    setIds((prev) => { const next = new Set(prev); if (had) next.delete(id); else next.add(id); return next })
    try {
      await (had ? authApi.removeFavorite(id) : authApi.addFavorite(id))
    } catch {
      setIds((prev) => { const next = new Set(prev); if (had) next.add(id); else next.delete(id); return next })
    }
  }, [ids])

  const value = useMemo(() => ({ ids, toggle, enabled: isAuthenticated }), [ids, toggle, isAuthenticated])
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components -- хук контекста лежит рядом с провайдером
export const useFavorites = () => useContext(FavoritesContext)

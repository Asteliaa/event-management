import { createContext, useContext, useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import { API_URL } from '../api/client.js'
import { resolveSocketUrl } from '../api/config.js'
import { useAuth } from './AuthContext.jsx'

const SocketContext = createContext({ socket: null, connected: false, online: [] })

const SOCKET_URL = resolveSocketUrl(API_URL, window.location.origin)

export function SocketProvider ({ children }) {
  const { token, isAuthenticated } = useAuth()
  const [socket, setSocket] = useState(null)
  const [connected, setConnected] = useState(false)
  const [online, setOnline] = useState([])

  useEffect(() => {
    if (!isAuthenticated || !token) return undefined
    const s = io(SOCKET_URL, { auth: { token }, transports: ['websocket'], reconnectionAttempts: 10 })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- соединение создаётся в эффекте (внешняя система), его экземпляр отдаётся потребителям
    setSocket(s)
    s.on('connect', () => setConnected(true))
    s.on('disconnect', () => setConnected(false))
    s.on('connect_error', () => setConnected(false))
    s.on('users:online', setOnline)
    return () => {
      s.disconnect()
      setSocket(null)
      setConnected(false)
      setOnline([])
    }
  }, [token, isAuthenticated])

  return <SocketContext.Provider value={{ socket, connected, online }}>{children}</SocketContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components -- хук контекста лежит рядом с провайдером
export const useSocket = () => useContext(SocketContext)

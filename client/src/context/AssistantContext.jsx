import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { assistantApi } from '../api/index.js'
import { track } from '../analytics/plausible.js'
import { GREETING, buildRequest, resultsBucket } from '../utils/assistant.js'

// Состояние чата с Гридом. Хранится выше страниц (в Layout), поэтому переход на карточку мероприятия
// и возврат назад не стирают историю; после перезагрузки страницы история пустая
const AssistantContext = createContext(null)

const greeting = () => ({ id: 'greeting', role: 'assistant', text: GREETING, local: true })

export function AssistantProvider ({ children }) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState(() => [greeting()])
  const [status, setStatus] = useState('idle') // idle | loading | error
  const [errorKind, setErrorKind] = useState('')
  const openerRef = useRef(null)
  const seq = useRef(0)
  const msgId = useRef(0)
  const messagesRef = useRef(messages)
  // состояние и ref меняются вместе: send и retry всегда видят актуальную историю
  const commit = useCallback((next) => { messagesRef.current = next; setMessages(next) }, [])

  // from: 'home' | 'catalog'; кнопка, открывшая чат, запоминается для возврата фокуса
  const openChat = useCallback((from, opener) => {
    openerRef.current = opener || document.activeElement
    setOpen(true)
    track('Assistant Open', { from })
  }, [])

  // restoreFocus = false, когда пользователь ушел по ссылке: фокус остается на новой странице
  const closeChat = useCallback((restoreFocus = true) => {
    setOpen(false)
    if (restoreFocus) {
      const el = openerRef.current
      setTimeout(() => { if (el?.isConnected) el.focus() }, 0)
    }
  }, [])

  const request = useCallback(async (history) => {
    const my = ++seq.current
    setStatus('loading')
    setErrorKind('')
    try {
      const res = await assistantApi.chat(buildRequest(history))
      if (my !== seq.current) return
      const events = Array.isArray(res.events) ? res.events : []
      const reply = {
        id: `m${++msgId.current}`,
        role: 'assistant',
        text: String(res.reply || ''),
        options: Array.isArray(res.options) ? res.options : [],
        events,
        filters: res.filters || null,
        action: res.action,
        source: res.source
      }
      commit([...messagesRef.current, reply])
      setStatus('idle')
      track('Assistant Message', { source: res.source, action: res.action, results: resultsBucket(events.length) })
    } catch (e) {
      if (my !== seq.current) return
      setErrorKind(e?.response?.status === 429 ? 'limit' : 'network')
      setStatus('error')
    }
  }, [commit])

  const send = useCallback((text) => {
    const clean = String(text || '').trim().slice(0, 300)
    if (!clean || status === 'loading') return false
    const next = [...messagesRef.current, { id: `m${++msgId.current}`, role: 'user', text: clean }]
    commit(next)
    request(next)
    return true
  }, [commit, request, status])

  const retry = useCallback(() => request(messagesRef.current), [request])

  const reset = useCallback(() => {
    seq.current += 1
    commit([greeting()])
    setStatus('idle')
    setErrorKind('')
  }, [commit])

  const value = useMemo(() => ({
    open, messages, status, errorKind, openChat, closeChat, send, retry, reset
  }), [open, messages, status, errorKind, openChat, closeChat, send, retry, reset])

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components -- хук контекста лежит рядом с провайдером
export function useAssistant () {
  const ctx = useContext(AssistantContext)
  if (!ctx) throw new Error('useAssistant вызван вне AssistantProvider')
  return ctx
}

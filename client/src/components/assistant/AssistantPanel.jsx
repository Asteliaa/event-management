import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { RotateCcw, Send, X } from 'lucide-react'
import Grid from './Grid.jsx'
import useScrollLock from '../../hooks/useScrollLock.js'
import useKeyboardInset from '../../hooks/useKeyboardInset.js'
import { useAssistant } from '../../context/AssistantContext.jsx'
import { track } from '../../analytics/plausible.js'
import { LIMIT_ERROR, LLM_NOTE, MAX_TEXT, NETWORK_ERROR, SUGGESTIONS, cardInfo, catalogUrl } from '../../utils/assistant.js'

function EventCard ({ event, onOpen }) {
  const { when, where, seats } = cardInfo(event)
  return (
    <Link to={`/events/${event.id}`} className='assistant-card' onClick={() => onOpen(event)}>
      <span className='assistant-card__title'>{event.title}</span>
      <span className='assistant-card__meta'>{when}</span>
      <span className='assistant-card__meta'>{where}</span>
      {seats && <span className='assistant-card__seats'>{seats}</span>}
    </Link>
  )
}

function Message ({ message, isLast, isLastResult, canAnswer, onSend, onLeave }) {
  if (message.role === 'user') {
    return <div className='assistant-msg assistant-msg--user'><p className='assistant-bubble'>{message.text}</p></div>
  }
  const onCard = (event) => { track('Assistant Event Click', { eventId: event.id }); onLeave() }
  return (
    <div className='assistant-msg'>
      <Grid size={32} state='idle' className='assistant-msg__grid' />
      <div className='assistant-msg__body'>
        <p className='assistant-bubble'>{message.text}</p>
        {message.id === 'greeting' && canAnswer && isLast && (
          <div className='assistant-chips'>
            {SUGGESTIONS.map((s) => <button key={s} type='button' className='assistant-chip' onClick={() => onSend(s)}>{s}</button>)}
          </div>
        )}
        {message.options?.length > 0 && isLast && canAnswer && (
          <div className='assistant-chips'>
            {message.options.map((o) => <button key={o} type='button' className='assistant-chip' onClick={() => onSend(o)}>{o}</button>)}
          </div>
        )}
        {message.events?.length > 0 && (
          <div className='assistant-cards'>
            {message.events.map((e) => <EventCard key={e.id} event={e} onOpen={onCard} />)}
          </div>
        )}
        {isLastResult && (
          <Link to={catalogUrl(message.filters || {})} className='assistant-all' onClick={onLeave}>Показать все в каталоге</Link>
        )}
      </div>
    </div>
  )
}

// Чат с Гридом: панель справа на компьютере, нижний лист на телефоне (стили: styles/assistant.css)
export default function AssistantPanel () {
  const { open, messages, status, errorKind, closeChat, send, retry, reset } = useAssistant()
  const [text, setText] = useState('')
  const inputRef = useRef(null)
  const logRef = useRef(null)
  const panelRef = useRef(null)
  const dragRef = useRef(null)
  const loading = status === 'loading'
  const sheet = typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 720px)').matches
  // на телефоне лист закрывает страницу: она не прокручивается под ним, а поле ввода поднимается над клавиатурой
  useScrollLock(open && sheet)
  useKeyboardInset(open && sheet)

  // при открытии фокус в поле ввода; Esc закрывает чат и возвращает фокус на кнопку, открывшую его
  useEffect(() => {
    if (!open) return undefined
    inputRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') closeChat(true) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, closeChat])

  // на телефоне лист работает как модальное окно: остальная страница недоступна для фокуса и чтения с экрана
  useEffect(() => {
    if (!open || !window.matchMedia?.('(max-width: 720px)').matches) return undefined
    const rest = [...(panelRef.current?.parentElement?.children || [])].filter((el) => !el.contains(panelRef.current) && !el.classList.contains('assistant-scrim') && !el.classList.contains('toasts'))
    rest.forEach((el) => el.setAttribute('inert', ''))
    return () => rest.forEach((el) => el.removeAttribute('inert'))
  }, [open])

  // после ответа поле снова доступно: фокус возвращается в него, если не ушел за пределы чата
  useEffect(() => {
    if (!open || loading) return
    const active = document.activeElement
    if (active === document.body || panelRef.current?.contains(active)) inputRef.current?.focus()
  }, [open, loading])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, status, open])

  if (!open) return null

  // свайп вниз по шапке листа закрывает чат; короткий жест возвращает лист на место
  const dragStart = (e) => { if (sheet) dragRef.current = { y: e.touches[0].clientY, dy: 0 } }
  const dragMove = (e) => {
    const d = dragRef.current
    if (!d || !panelRef.current) return
    d.dy = Math.max(0, e.touches[0].clientY - d.y)
    panelRef.current.style.transition = 'none'
    panelRef.current.style.transform = `translateY(${d.dy}px)`
  }
  const dragEnd = () => {
    const d = dragRef.current
    dragRef.current = null
    if (!d || !panelRef.current) return
    panelRef.current.style.transition = ''
    panelRef.current.style.transform = ''
    if (d.dy > 80) closeChat(true)
  }

  const lastIdx = messages.length - 1
  let lastResult = -1
  messages.forEach((m, i) => { if (m.events?.length) lastResult = i })
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && !m.local)
  const llm = lastAssistant?.source === 'llm'
  const mascot = loading
    ? 'thinking'
    : lastAssistant && lastIdx === messages.indexOf(lastAssistant) && lastAssistant.action === 'search'
      ? (lastAssistant.events?.length ? 'found' : 'empty')
      : 'idle'

  const submit = (e) => {
    e?.preventDefault()
    if (send(text)) setText('')
  }

  return (
    <>
      <div className='assistant-scrim' aria-hidden='true' onClick={() => closeChat(true)} />
      <section className='assistant' role='dialog' aria-label='Грид, помощник по выбору' ref={panelRef}>
        <div className='assistant__head' onTouchStart={dragStart} onTouchMove={dragMove} onTouchEnd={dragEnd} onTouchCancel={dragEnd}>
          <span className='assistant__grip' aria-hidden='true' />
          <Grid size={40} state={mascot} />
          <span className='assistant__title'>Грид, помощник по выбору</span>
          <button type='button' className='btn btn--quiet btn--sm' aria-label='Начать заново' onClick={reset}><RotateCcw size={16} aria-hidden='true' /><span className='assistant__restart-label'>Начать заново</span></button>
          <button type='button' className='btn btn--quiet btn--icon btn--sm' aria-label='Закрыть чат' onClick={() => closeChat(true)}><X size={20} aria-hidden='true' /></button>
        </div>
        <div className='assistant__log' role='log' aria-live='polite' aria-label='Переписка с Гридом' ref={logRef}>
          {messages.map((m, i) => (
            <Message
              key={m.id} message={m} isLast={i === lastIdx} isLastResult={i === lastResult} canAnswer={!loading}
              onSend={send} onLeave={() => closeChat(false)}
            />
          ))}
          {loading && (
            <div className='assistant-msg'>
              <Grid size={32} state='thinking' className='assistant-msg__grid' />
              <p className='assistant-bubble'>Ищу подходящие мероприятия</p>
            </div>
          )}
          {status === 'error' && (
            <div className='assistant-msg'>
              <Grid size={32} state='empty' className='assistant-msg__grid' />
              <div className='assistant-msg__body'>
                <p className='assistant-bubble'>{errorKind === 'limit' ? LIMIT_ERROR : NETWORK_ERROR}</p>
                <button type='button' className='assistant-chip' onClick={retry}>Повторить</button>
              </div>
            </div>
          )}
        </div>
        <form className='assistant__form' onSubmit={submit}>
          <div className='assistant__row'>
            <textarea
              ref={inputRef} value={text} rows={2} maxLength={MAX_TEXT} disabled={loading}
              aria-label='Сообщение Гриду' placeholder='Например: онлайн по IT на выходных'
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e) }}
            />
            <button type='submit' className='btn btn--primary btn--icon' aria-label='Отправить' disabled={loading || !text.trim()}><Send size={18} aria-hidden='true' /></button>
          </div>
          {llm && <p className='assistant__note'>{LLM_NOTE}</p>}
        </form>
      </section>
    </>
  )
}

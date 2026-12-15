import { useEffect } from 'react'

// Блокировка прокрутки страницы под модальным окном и нижним листом. Счётчик нужен, чтобы вложенные окна
// (например, подтверждение поверх списка участников) не снимали блокировку раньше времени.
let locks = 0
let saved = null

export function lockScroll () {
  if (typeof document === 'undefined') return () => {}
  if (locks === 0) {
    const html = document.documentElement
    // место под полосу прокрутки сохраняется, иначе на десктопе страница дёргается вбок
    const gap = window.innerWidth - html.clientWidth
    saved = { htmlOverflow: html.style.overflow, bodyOverflow: document.body.style.overflow, paddingRight: document.body.style.paddingRight }
    html.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    if (gap > 0) document.body.style.paddingRight = `${gap}px`
  }
  locks += 1
  let released = false
  return () => {
    if (released) return
    released = true
    locks -= 1
    if (locks === 0 && saved) {
      document.documentElement.style.overflow = saved.htmlOverflow
      document.body.style.overflow = saved.bodyOverflow
      document.body.style.paddingRight = saved.paddingRight
      saved = null
    }
  }
}

export default function useScrollLock (active = true) {
  useEffect(() => (active ? lockScroll() : undefined), [active])
}

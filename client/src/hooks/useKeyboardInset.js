import { useEffect } from 'react'

// Экранная клавиатура на телефоне уменьшает только визуальную область (visualViewport), а не окно страницы,
// поэтому закреплённый снизу лист остаётся под клавиатурой. Хук записывает высоту клавиатуры в --kb-inset.
export function keyboardInset (vv, innerHeight) {
  if (!vv) return 0
  return Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))
}

export default function useKeyboardInset (active = true) {
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return undefined
    const root = document.documentElement
    const update = () => root.style.setProperty('--kb-inset', `${keyboardInset(vv, window.innerHeight)}px`)
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      root.style.removeProperty('--kb-inset')
    }
  }, [active])
}

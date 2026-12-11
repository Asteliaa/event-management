import { describe, expect, it, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'

import { lockScroll } from '../../src/hooks/useScrollLock.js'
import useKeyboardInset, { keyboardInset } from '../../src/hooks/useKeyboardInset.js'

afterEach(() => {
  document.documentElement.style.cssText = ''
  document.body.style.cssText = ''
  delete window.visualViewport
})

describe('блокировка прокрутки под окном', () => {
  it('закрывает страницу и возвращает прежние значения', () => {
    document.body.style.overflow = 'scroll'
    const release = lockScroll()
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.body.style.overflow).toBe('hidden')
    release()
    expect(document.body.style.overflow).toBe('scroll')
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('вложенные окна снимают блокировку только вместе', () => {
    const a = lockScroll()
    const b = lockScroll()
    a()
    expect(document.body.style.overflow).toBe('hidden')
    b()
    expect(document.body.style.overflow).toBe('')
  })

  it('повторное снятие одним окном безвредно', () => {
    const a = lockScroll()
    const b = lockScroll()
    a(); a()
    expect(document.body.style.overflow).toBe('hidden')
    b()
    expect(document.body.style.overflow).toBe('')
  })
})

describe('отступ под экранной клавиатурой', () => {
  it('считается по visualViewport', () => {
    expect(keyboardInset({ height: 500, offsetTop: 0 }, 800)).toBe(300)
    expect(keyboardInset({ height: 500, offsetTop: 40 }, 800)).toBe(260)
    expect(keyboardInset({ height: 800, offsetTop: 0 }, 800)).toBe(0)
    expect(keyboardInset(undefined, 800)).toBe(0)
  })

  it('записывает --kb-inset, обновляет при изменении и убирает при закрытии', () => {
    const handlers = {}
    const vv = { height: 800, offsetTop: 0, addEventListener: (n, f) => { handlers[n] = f }, removeEventListener: (n) => { delete handlers[n] } }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
    const { unmount } = renderHook(() => useKeyboardInset(true))
    const root = document.documentElement
    expect(root.style.getPropertyValue('--kb-inset')).toBe(`${Math.max(0, window.innerHeight - 800)}px`)
    vv.height = window.innerHeight - 280
    handlers.resize()
    expect(root.style.getPropertyValue('--kb-inset')).toBe('280px')
    unmount()
    expect(root.style.getPropertyValue('--kb-inset')).toBe('')
    expect(handlers.resize).toBeUndefined()
  })
})

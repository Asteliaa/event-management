import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'

import Grid from '../../src/components/assistant/Grid.jsx'
import { GRID_STATES } from '../../src/components/assistant/gridStates.js'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('маскот Грид', () => {
  it('доступен как изображение с подписью', () => {
    render(<Grid />)
    expect(screen.getByRole('img', { name: 'Пингвин Грид' })).toBeInTheDocument()
  })

  it.each(GRID_STATES)('состояние %s отражается в классе и атрибуте', (state) => {
    render(<Grid state={state} />)
    const svg = screen.getByRole('img', { name: 'Пингвин Грид' })
    expect(svg).toHaveAttribute('data-state', state)
    expect(svg).toHaveClass(`grid-mascot--${state}`)
  })

  it('неизвестное состояние считается покоем', () => {
    render(<Grid state='dance' />)
    expect(screen.getByRole('img')).toHaveAttribute('data-state', 'idle')
  })

  it('размер задаёт ширину и пропорциональную высоту', () => {
    render(<Grid size={96} />)
    const svg = screen.getByRole('img')
    expect(svg).toHaveAttribute('width', '96')
    expect(svg).toHaveAttribute('height', '112')
  })

  it('не использует растровые изображения и внешние ссылки', () => {
    const { container } = render(<Grid state='found' />)
    expect(container.querySelector('image, use, foreignObject')).toBeNull()
  })

  it('моргает в покое', () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    render(<Grid />)
    const svg = screen.getByRole('img')
    expect(svg).not.toHaveClass('is-blink')
    act(() => { vi.advanceTimersByTime(6000) })
    let seen = false
    for (let i = 0; i < 60; i += 1) { act(() => { vi.advanceTimersByTime(100) }); if (svg.classList.contains('is-blink')) seen = true }
    expect(seen).toBe(true)
  })

  it('не моргает при запрете анимаций и в других состояниях', () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { unmount } = render(<Grid />)
    act(() => { vi.advanceTimersByTime(20000) })
    expect(screen.getByRole('img')).not.toHaveClass('is-blink')
    unmount()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    render(<Grid state='thinking' />)
    act(() => { vi.advanceTimersByTime(20000) })
    expect(screen.getByRole('img')).not.toHaveClass('is-blink')
  })
})

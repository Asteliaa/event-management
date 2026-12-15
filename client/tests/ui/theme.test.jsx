import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from '../../src/context/ThemeContext.jsx'
import ThemeSwitch from '../../src/components/ui/ThemeSwitch.jsx'

const setup = () => render(<ThemeProvider><ThemeSwitch /></ThemeProvider>)

describe('переключатель темы', () => {
  it('по умолчанию следует системной настройке', () => {
    setup()
    expect(screen.getByRole('radio', { name: /Как в системе/ })).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('тёмная тема сохраняется, системная сбрасывает выбор', async () => {
    setup()
    await userEvent.click(screen.getByRole('radio', { name: /Тёмная/ }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('meetgrid:theme')).toBe('dark')
    await userEvent.click(screen.getByRole('radio', { name: /Как в системе/ }))
    expect(localStorage.getItem('meetgrid:theme')).toBeNull()
  })

  it('значение прежнего ключа eventhub:theme переносится в meetgrid:theme', () => {
    localStorage.setItem('eventhub:theme', 'dark')
    setup()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('meetgrid:theme')).toBe('dark')
    expect(localStorage.getItem('eventhub:theme')).toBeNull()
  })
})

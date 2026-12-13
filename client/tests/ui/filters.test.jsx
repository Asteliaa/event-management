import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../src/api/index.js', () => ({
  categoriesApi: { list: () => Promise.resolve([{ id: 1, name: 'IT', eventsCount: 3 }]) },
  eventsApi: { cities: () => Promise.resolve(['Минск']) },
}))

import EventFilters from '../../src/components/events/EventFilters.jsx'
import { periodRange } from '../../src/utils/period.js'
import { renderRouted } from './helpers.jsx'

describe('фильтры афиши', () => {
  it('переключает формат, период и онлайн', async () => {
    const onChange = vi.fn()
    renderRouted(<EventFilters values={{}} search='' onSearch={() => {}} onChange={onChange} onReset={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Вебинары' }))
    expect(onChange).toHaveBeenCalledWith('type', 'webinar')
    await userEvent.click(screen.getByRole('button', { name: 'Прошедшие' }))
    expect(onChange).toHaveBeenCalledWith('when', 'past')
    await userEvent.click(screen.getByRole('button', { name: 'Только онлайн' }))
    expect(onChange).toHaveBeenCalledWith('online', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Только офлайн' }))
    expect(onChange).toHaveBeenCalledWith('online', 'false')
  })

  it('«Сбросить» появляется только при активных фильтрах', async () => {
    const onReset = vi.fn()
    const { rerender } = renderRouted(<EventFilters values={{}} search='' onSearch={() => {}} onChange={() => {}} onReset={onReset} />)
    expect(screen.queryByRole('button', { name: 'Сбросить' })).toBeNull()
    rerender(<EventFilters values={{ type: 'meeting' }} search='' onSearch={() => {}} onChange={() => {}} onReset={onReset} />)
    await userEvent.click(screen.getByRole('button', { name: 'Сбросить' }))
    expect(onReset).toHaveBeenCalled()
  })

  it('границы периода: неделя с понедельника, следующая неделя, месяц', () => {
    const now = new Date(2026, 11, 9, 12) // среда
    const week = periodRange('week', now)
    expect(new Date(week.to).getDay()).toBe(1)
    const next = periodRange('next-week', now)
    expect(new Date(next.from).getDay()).toBe(1)
    expect(new Date(next.from).getTime()).toBe(new Date(week.to).getTime())
    expect(new Date(periodRange('month', now).to).getDate()).toBe(1)
    expect(periodRange('', now)).toEqual({})
  })
})

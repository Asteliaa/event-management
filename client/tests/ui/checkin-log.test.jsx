import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'

const checkInStats = vi.fn()
const stats = vi.fn()
vi.mock('../../src/api/index.js', () => ({ eventsApi: { checkInStats: (...a) => checkInStats(...a), stats: (...a) => stats(...a) } }))
const handlers = {}
const socket = { on: (n, f) => { handlers[n] = f }, off: (n) => { delete handlers[n] } }
vi.mock('../../src/context/SocketContext.jsx', () => ({ useSocket: () => ({ socket }) }))

import CheckinLogTab from '../../src/components/events/CheckinLogTab.jsx'

const full = {
  event: { id: '7', title: 'Митап', timezone: 'Europe/Minsk' },
  intervalMinutes: 10,
  totals: { admitted: 3, already: 1, rejected: 2, total: 6 },
  reasons: [{ reason: 'INVALID_SIGNATURE', count: 2 }],
  intervals: [
    { start: '2030-01-01T10:00:00.000Z', count: 2 },
    { start: '2030-01-01T10:10:00.000Z', count: 0 },
    { start: '2030-01-01T10:20:00.000Z', count: 1 },
  ],
  recent: [
    { at: '2030-01-01T10:21:00.000Z', result: 'rejected', reason: 'INVALID_SIGNATURE', method: 'manual', participant: null },
    { at: '2030-01-01T10:05:00.000Z', result: 'admitted', reason: null, method: 'camera', participant: { name: 'Анна Петрова' } },
  ],
}

beforeEach(() => { checkInStats.mockReset(); Object.keys(handlers).forEach((k) => delete handlers[k]) })

describe('вкладка «Вход»', () => {
  it('показывает счетчики, причины отказов, график и последние сканы', async () => {
    checkInStats.mockResolvedValue(full)
    render(<CheckinLogTab eventId='7' />)
    expect(await screen.findByText('Впущено')).toBeInTheDocument()
    expect(screen.getByText('Повторные попытки')).toBeInTheDocument()
    expect(screen.getByText('Отказы')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /График прихода/ })).toBeInTheDocument()
    expect(screen.getByText(/Подпись не совпала: /)).toBeInTheDocument()
    expect(screen.getByText('Анна Петрова', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Вручную')).toBeInTheDocument()
  })

  it('пустое состояние: «Сканов пока не было»', async () => {
    checkInStats.mockResolvedValue({ ...full, totals: { admitted: 0, already: 0, rejected: 0, total: 0 }, reasons: [], intervals: [], recent: [] })
    render(<CheckinLogTab eventId='7' />)
    expect(await screen.findByText('Сканов пока не было')).toBeInTheDocument()
  })

  it('состояние ошибки: журнал недоступен, есть кнопка «Повторить»', async () => {
    checkInStats.mockRejectedValue({ response: { data: { error: { code: 'CHECKIN_LOG_UNAVAILABLE', message: 'Журнал сканов временно недоступен.' } } } })
    render(<CheckinLogTab eventId='7' />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Повторить/ })).toBeInTheDocument()
  })

  it('событие checkin:new обновляет данные без перезагрузки', async () => {
    checkInStats.mockResolvedValue(full)
    render(<CheckinLogTab eventId='7' />)
    await screen.findByText('Впущено')
    checkInStats.mockResolvedValue({ ...full, totals: { admitted: 4, already: 1, rejected: 2, total: 7 } })
    vi.useFakeTimers()
    act(() => handlers['checkin:new']({ eventId: '7' }))
    act(() => handlers['checkin:new']({ eventId: '999' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    vi.useRealTimers()
    expect(await screen.findByText('4')).toBeInTheDocument()
    expect(checkInStats).toHaveBeenCalledTimes(2)
    fireEvent.click(document.body)
  })
})

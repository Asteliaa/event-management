import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { Route, Routes } from 'react-router'

vi.mock('../../src/analytics/plausible.js', () => ({ track: vi.fn() }))
vi.mock('../../src/api/index.js', () => ({
  registrationsApi: {
    ticket: () => Promise.resolve({
      token: 'EH1.abc',
      qr: '<svg xmlns="http://www.w3.org/2000/svg"/>',
      attended: false,
      event: { id: 7, title: 'Митап', startsAt: '2026-12-17T15:30:00.000Z', timezone: 'Europe/Minsk' },
    })
  },
  eventsApi: { get: () => Promise.resolve({ id: 7, type: 'meeting', location: { online: true } }), calendarUrl: (id) => `/cal/${id}` },
}))

import TicketPage from '../../src/pages/tickets/TicketPage.jsx'
import { renderRouted } from './helpers.jsx'

describe('билет', () => {
  it('показывает QR-код, дату, формат и запасной код', async () => {
    renderRouted(<Routes><Route path='/tickets/:id' element={<TicketPage />} /></Routes>, '/tickets/4')
    const qr = await screen.findByAltText('QR-код билета')
    expect(qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(screen.getByText('17.12')).toBeInTheDocument()
    expect(await screen.findByText('Встреча')).toBeInTheDocument()
    expect(screen.getByText('EH1.abc')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Добавить в календарь/ })).toHaveAttribute('href', '/cal/7')
  })
})

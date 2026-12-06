import { MemoryRouter } from 'react-router';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

export const baseEvent = {
  id: 7, title: 'Конференция DevDay', type: 'conference', status: 'published', phase: 'upcoming',
  startsAt: '2026-12-12T07:00:00.000Z', endsAt: '2026-12-12T15:00:00.000Z', timezone: 'Europe/Minsk',
  capacity: 200, seatsTaken: 180, seatsLeft: 20, registrationOpen: true, formVersion: 1,
  location: { online: false, city: 'Минск', venue: 'IT-парк' }, category: { id: 1, name: 'IT', color: '#7C3AED' },
  myRegistration: null, myWaitlist: null, myReminders: [],
};

export const renderRouted = (ui, route = '/') => render(<MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>);

export const notifyMock = vi.fn();

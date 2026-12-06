import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

vi.mock('../../src/context/AuthContext.jsx', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 1 } }) }));
vi.mock('../../src/context/NotificationContext.jsx', () => ({ useNotifications: () => ({ notify: vi.fn() }) }));
vi.mock('../../src/context/SocketContext.jsx', () => ({ useSocket: () => ({ socket: null }) }));
vi.mock('../../src/api/index.js', () => ({
  eventsApi: { questions: () => Promise.resolve({ formVersion: 1, questions: [] }), calendarUrl: (id) => `/cal/${id}` },
  registrationsApi: {}, waitlistApi: {}, authApi: {}, remindersApi: {},
}));

import { RegistrationPanel } from '../../src/pages/EventPage.jsx';
import { baseEvent, renderRouted } from './helpers.jsx';

const panel = (event) => renderRouted(<RegistrationPanel event={event} onChange={() => {}} onReload={() => {}} />);

describe('состояния правой колонки мероприятия', () => {
  it('регистрация открыта: кнопка «Записаться»', async () => {
    panel(baseEvent);
    expect(await screen.findByRole('button', { name: 'Записаться' })).toBeInTheDocument();
  });

  it('регистрация закрыта', () => {
    panel({ ...baseEvent, registrationOpen: false });
    expect(screen.getByText(/Регистрация закрыта организатором/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Записаться' })).toBeNull();
  });

  it('места заняты: лист ожидания с согласием на автозапись', () => {
    panel({ ...baseEvent, seatsTaken: 200, seatsLeft: 0, waitlistOpen: true });
    expect(screen.getByText('Все места заняты')).toBeInTheDocument();
    expect(screen.getByLabelText(/автоматически/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /очередь/ })).toBeDisabled();
  });

  it('в очереди: показывает позицию', () => {
    panel({ ...baseEvent, seatsTaken: 200, seatsLeft: 0, waitlistOpen: true, myWaitlist: { id: 3, ahead: 2, status: 'waiting' } });
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText(/впереди 2/)).toBeInTheDocument();
  });

  it('вы записаны: билет, календарь, отмена', () => {
    panel({ ...baseEvent, myRegistration: { id: 11 } });
    expect(screen.getByText('Вы записаны')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Открыть билет/ })).toHaveAttribute('href', '/tickets/11');
    expect(screen.getByRole('button', { name: 'Отменить запись' })).toBeInTheDocument();
  });

  it('идёт сейчас', () => {
    panel({ ...baseEvent, phase: 'live' });
    expect(screen.getByText(/Идёт сейчас/)).toBeInTheDocument();
  });

  it('завершено', () => {
    panel({ ...baseEvent, phase: 'finished' });
    expect(screen.getByText(/Мероприятие завершено/)).toBeInTheDocument();
  });

  it('отменено с причиной', () => {
    panel({ ...baseEvent, status: 'cancelled', cancelReason: 'Болезнь спикера' });
    expect(screen.getByText('Мероприятие отменено')).toBeInTheDocument();
    expect(screen.getByText(/Болезнь спикера/)).toBeInTheDocument();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

vi.mock('../../src/context/FavoritesContext.jsx', () => ({
  useFavorites: () => ({ ids: new Set([7]), toggle: vi.fn(), enabled: true }),
}));

import EventRow, { SeatsBar } from '../../src/components/events/EventCard.jsx';
import { baseEvent, renderRouted } from './helpers.jsx';

describe('карточка мероприятия', () => {
  it('показывает формат, крупную дату, название, место и полосу мест', () => {
    renderRouted(<EventRow event={baseEvent} />);
    expect(screen.getByText('Конференция')).toBeInTheDocument();
    expect(screen.getByText('12.12')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Конференция DevDay/ })).toHaveAttribute('href', '/events/7');
    expect(screen.getByText('Минск, IT-парк')).toBeInTheDocument();
    expect(screen.getByText('180/200')).toBeInTheDocument();
    expect(screen.getByText('Осталось 20 мест')).toBeInTheDocument();
  });

  it('сердечко отражает избранное и имеет подпись для скринридера', () => {
    renderRouted(<EventRow event={baseEvent} />);
    const heart = screen.getByRole('button', { name: /Убрать из избранного/ });
    expect(heart).toHaveAttribute('aria-pressed', 'true');
  });

  it('при нуле мест предлагает очередь', () => {
    renderRouted(<SeatsBar event={{ ...baseEvent, seatsTaken: 200, seatsLeft: 0 }} />);
    expect(screen.getByText('Мест нет, можно встать в очередь')).toBeInTheDocument();
  });

  it('склоняет «место» и показывает отмену', () => {
    renderRouted(<EventRow event={{ ...baseEvent, seatsTaken: 199, seatsLeft: 1, status: 'cancelled' }} />);
    expect(screen.getByText('Осталось 1 место')).toBeInTheDocument();
    expect(screen.getByText('Отменено')).toBeInTheDocument();
  });
});

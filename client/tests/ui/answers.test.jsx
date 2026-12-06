import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../src/context/NotificationContext.jsx', () => ({ useNotifications: () => ({ notify: vi.fn() }) }));

import AnswersModal from '../../src/components/events/AnswersModal.jsx';

const form = { formVersion: 3, questions: [{ id: 5, label: 'Название команды', kind: 'text', required: true }] };

describe('окно вопросов при записи', () => {
  it('не отправляет без обязательного ответа', async () => {
    const onSubmit = vi.fn();
    render(<AnswersModal title="Регистрация" form={form} submitLabel="Подтвердить" onSubmit={onSubmit} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('отправляет версию формы и ответы', async () => {
    const onSubmit = vi.fn().mockResolvedValue({});
    render(<AnswersModal title="Регистрация" form={form} submitLabel="Подтвердить" onSubmit={onSubmit} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText(/Название команды/), 'Альфа');
    await userEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ formVersion: 3 }));
  });

  it('закрывается по Escape', async () => {
    const onClose = vi.fn();
    render(<AnswersModal title="Регистрация" form={form} submitLabel="Подтвердить" onSubmit={() => {}} onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});

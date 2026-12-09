import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const chat = vi.fn()
vi.mock('../../src/api/index.js', () => ({ assistantApi: { chat: (...a) => chat(...a) } }))

import { AssistantProvider } from '../../src/context/AssistantContext.jsx'
import AssistantPanel from '../../src/components/assistant/AssistantPanel.jsx'
import AskGridButton from '../../src/components/assistant/AskGridButton.jsx'
import GridIntro from '../../src/components/assistant/GridIntro.jsx'
import { baseEvent } from './helpers.jsx'
import { buildRequest, catalogUrl, resultsBucket, toRequestMessages } from '../../src/utils/assistant.js'

const Where = () => <p data-testid='where'>{useLocation().pathname + useLocation().search}</p>

function Harness () {
  return (
    <AssistantProvider>
      <Routes>
        <Route path='/' element={<GridIntro />} />
        <Route path='/events' element={<AskGridButton />} />
        <Route path='/events/:id' element={<p>Страница мероприятия</p>} />
      </Routes>
      <Where />
      <AssistantPanel />
    </AssistantProvider>
  )
}

const renderAt = (route = '/events') => render(<MemoryRouter initialEntries={[route]}><Harness /></MemoryRouter>)
const input = () => screen.getByRole('textbox', { name: 'Сообщение Гриду' })
const ev = { ...baseEvent, id: 7, title: 'DevDay по Node.js', capacity: 200, seatsLeft: 3 }
const found = (extra = {}) => ({ action: 'search', reply: 'Нашел одну встречу', events: [ev], filters: { q: 'node', city: 'Минск', format: 'online', dateFrom: '2026-12-12T00:00:00+01:00', dateTo: '2026-12-13T23:59:59+01:00' }, source: 'rules', ...extra })

let plausible
beforeEach(() => { chat.mockReset(); plausible = vi.fn(); window.plausible = plausible })
afterEach(() => { delete window.plausible })

describe('открытие и закрытие чата', () => {
  it('кнопка в каталоге открывает чат, фокус в поле, Esc закрывает и возвращает фокус на кнопку', async () => {
    renderAt('/events')
    expect(screen.queryByRole('dialog')).toBeNull()
    const button = screen.getByRole('button', { name: /Спросить Грида/ })
    await userEvent.click(button)
    expect(screen.getByRole('dialog', { name: 'Грид, помощник по выбору' })).toBeInTheDocument()
    expect(input()).toHaveFocus()
    expect(plausible).toHaveBeenCalledWith('Assistant Open', { props: { from: 'catalog' } })
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(button).toHaveFocus())
  })

  it('крестик закрывает чат и возвращает фокус на кнопку', async () => {
    renderAt('/events')
    const button = screen.getByRole('button', { name: /Спросить Грида/ })
    await userEvent.click(button)
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть чат' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(button).toHaveFocus())
  })

  it('показывает приветствие, три подсказки и ленту с aria-live', async () => {
    renderAt('/events')
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    expect(screen.getByText(/Привет, я Грид/)).toBeInTheDocument()
    for (const name of ['Что есть на выходных', 'Онлайн по IT', 'Где есть свободные места']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('log')).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByText(/языковая модель/)).toBeNull()
  })
})

describe('облачко на главной', () => {
  it('показывает Грида и облачко, «Да, давай» открывает чат из главной', async () => {
    renderAt('/')
    expect(screen.getByText('Помочь с выбором?')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Пингвин Грид' })).toHaveAttribute('data-state', 'greet')
    await userEvent.click(screen.getByRole('button', { name: 'Да, давай' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(plausible).toHaveBeenCalledWith('Assistant Open', { props: { from: 'home' } })
  })

  it('крестик скрывает облачко, но не Грида, и закрытие запоминается', async () => {
    const first = renderAt('/')
    await userEvent.click(screen.getByRole('button', { name: 'Скрыть подсказку' }))
    expect(screen.queryByText('Помочь с выбором?')).toBeNull()
    expect(screen.getByRole('img', { name: 'Пингвин Грид' })).toBeInTheDocument()
    expect(localStorage.getItem('meetgrid:grid-bubble-closed')).toBe('1')
    first.unmount()
    renderAt('/')
    expect(screen.queryByText('Помочь с выбором?')).toBeNull()
    expect(screen.getByRole('button', { name: 'Спросить Грида' })).toBeInTheDocument()
  })

  it('работает, если localStorage недоступен', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    renderAt('/')
    expect(screen.getByText('Помочь с выбором?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Скрыть подсказку' }))
    expect(screen.queryByText('Помочь с выбором?')).toBeNull()
    get.mockRestore(); set.mockRestore()
  })
})

describe('диалог', () => {
  it('подсказка отправляется как сообщение, на сервер уходят роль, текст и пояс без приветствия', async () => {
    chat.mockResolvedValue(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Онлайн по IT' }))
    await screen.findByText('Нашел одну встречу')
    const body = chat.mock.calls[0][0]
    expect(body.messages).toEqual([{ role: 'user', text: 'Онлайн по IT' }])
    expect(typeof body.tz).toBe('string')
    expect(screen.queryByRole('button', { name: 'Онлайн по IT' })).toBeNull()
  })

  it('кнопки уточнения отправляют текст варианта', async () => {
    chat.mockResolvedValueOnce({ action: 'clarify', reply: 'Что вам ближе?', options: ['IT и технологии', 'Карьера'], source: 'rules' })
    chat.mockResolvedValueOnce(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'не знаю, куда сходить{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: 'Карьера' }))
    await screen.findByText('Нашел одну встречу')
    expect(chat.mock.calls[1][0].messages.map((m) => m.text)).toEqual(['не знаю, куда сходить', 'Что вам ближе?', 'Карьера'])
    expect(screen.queryByRole('button', { name: 'IT и технологии' })).toBeNull()
  })

  it('Enter отправляет, Shift+Enter переносит строку, поле ограничено 300 символами', async () => {
    chat.mockResolvedValue(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    expect(input()).toHaveAttribute('maxlength', '300')
    await userEvent.type(input(), 'первая{Shift>}{Enter}{/Shift}вторая')
    expect(chat).not.toHaveBeenCalled()
    expect(input()).toHaveValue('первая\nвторая')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(chat).toHaveBeenCalledTimes(1))
    expect(chat.mock.calls[0][0].messages[0].text).toBe('первая\nвторая')
  })

  it('во время запроса поле заблокировано, Грид думает; потом поле свободно и Грид нашел', async () => {
    let resolve
    chat.mockReturnValue(new Promise((_resolve) => { resolve = _resolve }))
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'онлайн{Enter}')
    expect(input()).toBeDisabled()
    expect(within(screen.getByRole('dialog')).getAllByRole('img', { name: 'Пингвин Грид' })[0]).toHaveAttribute('data-state', 'thinking')
    resolve(found())
    await screen.findByText('Нашел одну встречу')
    expect(input()).toBeEnabled()
    await waitFor(() => expect(input()).toHaveFocus())
    expect(within(screen.getByRole('dialog')).getAllByRole('img', { name: 'Пингвин Грид' })[0]).toHaveAttribute('data-state', 'found')
  })

  it('«ничего не нашлось» показывает Грида в состоянии empty', async () => {
    chat.mockResolvedValue({ action: 'search', reply: 'Ничего не нашлось. Попробуйте другую тему или даты', events: [], filters: { q: 'xyz' }, source: 'rules' })
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'xyz{Enter}')
    await screen.findByText(/Ничего не нашлось/)
    expect(within(screen.getByRole('dialog')).getAllByRole('img', { name: 'Пингвин Грид' })[0]).toHaveAttribute('data-state', 'empty')
    expect(screen.queryByText('Показать все в каталоге')).toBeNull()
  })

  it('строка про языковую модель только для source = llm', async () => {
    chat.mockResolvedValueOnce(found({ source: 'llm' }))
    chat.mockResolvedValueOnce(found({ source: 'rules' }))
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'один{Enter}')
    expect(await screen.findByText('Ответы готовит языковая модель. Личные данные ей не передаются')).toBeInTheDocument()
    await userEvent.type(input(), 'два{Enter}')
    await waitFor(() => expect(screen.queryByText(/языковая модель/)).toBeNull())
  })

  it('«Начать заново» очищает историю', async () => {
    chat.mockResolvedValue(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'онлайн{Enter}')
    await screen.findByText('Нашел одну встречу')
    await userEvent.click(screen.getByRole('button', { name: /Начать заново/ }))
    expect(screen.queryByText('Нашел одну встречу')).toBeNull()
    expect(screen.queryByText('онлайн')).toBeNull()
    expect(screen.getByRole('button', { name: 'Онлайн по IT' })).toBeInTheDocument()
  })

  it('на сервер уходят не больше 6 последних сообщений', async () => {
    chat.mockResolvedValue(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    for (let i = 1; i <= 5; i += 1) {
      await userEvent.type(input(), `запрос ${i}{Enter}`)
      await screen.findAllByText('Нашел одну встречу').then((a) => expect(a).toHaveLength(i))
    }
    expect(chat.mock.calls[4][0].messages).toHaveLength(6)
    expect(chat.mock.calls[4][0].messages.at(-1)).toEqual({ role: 'user', text: 'запрос 5' })
  })
})

describe('ошибки', () => {
  it('сетевая ошибка: сообщение и повтор без дублирования реплики', async () => {
    chat.mockRejectedValueOnce(new Error('network'))
    chat.mockResolvedValueOnce(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'онлайн{Enter}')
    expect(await screen.findByText('Не получилось связаться, попробуйте еще раз')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await screen.findByText('Нашел одну встречу')
    expect(screen.queryByText('Не получилось связаться, попробуйте еще раз')).toBeNull()
    expect(chat.mock.calls[1][0].messages).toEqual([{ role: 'user', text: 'онлайн' }])
    expect(screen.getAllByText('онлайн')).toHaveLength(1)
  })

  it('превышен лимит (429): отдельное сообщение', async () => {
    chat.mockRejectedValue({ response: { status: 429 } })
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'онлайн{Enter}')
    expect(await screen.findByText('Я немного устал, попробуйте через минуту')).toBeInTheDocument()
  })
})

describe('карточки и каталог', () => {
  async function withResult () {
    chat.mockResolvedValue(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'онлайн на выходных{Enter}')
    await screen.findByText('Нашел одну встречу')
  }

  it('карточка: название, дата и время, формат, город, свободные места; ссылка на мероприятие', async () => {
    await withResult()
    const card = screen.getByRole('link', { name: /DevDay по Node.js/ })
    expect(card).toHaveAttribute('href', '/events/7')
    expect(card).toHaveTextContent('Очно, Минск, IT-парк')
    expect(card).toHaveTextContent('Осталось 3 места')
    expect(card).toHaveTextContent(/12 дек\.?, 10:00/)
  })

  it('клик по карточке сворачивает чат, история остается при возврате, событие без текста', async () => {
    await withResult()
    await userEvent.click(screen.getByRole('link', { name: /DevDay по Node.js/ }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/events/7')
    expect(plausible).toHaveBeenCalledWith('Assistant Event Click', { props: { eventId: '7' } })
  })

  it('история сохраняется после закрытия и повторного открытия', async () => {
    await withResult()
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть чат' }))
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    expect(screen.getByText('Нашел одну встречу')).toBeInTheDocument()
    expect(screen.getByText('онлайн на выходных')).toBeInTheDocument()
  })

  it('ссылка «Показать все в каталоге» несет фильтры в параметрах URL', async () => {
    await withResult()
    const link = screen.getByRole('link', { name: 'Показать все в каталоге' })
    expect(link).toHaveAttribute('href', '/events?search=node&city=%D0%9C%D0%B8%D0%BD%D1%81%D0%BA&online=true&from=2026-12-12&to=2026-12-14')
    await userEvent.click(link)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('аналитика', () => {
  it('события сообщений содержат только source, action и results, без текста', async () => {
    chat.mockResolvedValue(found())
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: /Спросить Грида/ }))
    await userEvent.type(input(), 'секретный запрос про Варшаву{Enter}')
    await screen.findByText('Нашел одну встречу')
    expect(plausible).toHaveBeenCalledWith('Assistant Message', { props: { source: 'rules', action: 'search', results: '1-3' } })
    const all = JSON.stringify(plausible.mock.calls)
    expect(all).not.toContain('секретный')
    expect(all).not.toContain('Нашел одну встречу')
    expect(all).not.toContain('Варшав')
  })
})

describe('утилиты помощника', () => {
  it('toRequestMessages: без приветствия и ошибок, не больше 6, текст до 300 символов', () => {
    const list = [{ role: 'assistant', text: 'привет', local: true }]
    for (let i = 0; i < 8; i += 1) list.push({ role: i % 2 ? 'assistant' : 'user', text: ` ${i} `.padEnd(400, 'x') })
    list.push({ role: 'assistant', text: 'ошибка', error: true })
    const out = toRequestMessages(list)
    expect(out).toHaveLength(6)
    expect(out.every((m) => m.text.length <= 300)).toBe(true)
    expect(buildRequest(list).messages).toHaveLength(6)
  })

  it('catalogUrl: сопоставление фильтров и параметров каталога', () => {
    expect(catalogUrl({})).toBe('/events')
    expect(catalogUrl({ categoryId: 3, format: 'offline' })).toBe('/events?category=3&online=false')
    expect(catalogUrl({ dateFrom: '2026-12-31T00:00:00+01:00', dateTo: '2026-12-31T23:59:59+01:00' })).toBe('/events?from=2026-12-31&to=2027-01-01')
    expect(catalogUrl({ format: 'hybrid', timeFrom: '17:00', hasFreeSeats: true })).toBe('/events')
  })

  it('resultsBucket', () => {
    expect(resultsBucket(0)).toBe('0')
    expect(resultsBucket(2)).toBe('1-3')
  })
})

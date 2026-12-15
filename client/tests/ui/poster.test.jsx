import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import Poster from '../../src/components/events/Poster.jsx'

const ev = (over = {}) => ({ id: 7, type: 'webinar', tags: ['sql', 'backend'], ...over })
const markup = (event, props) => render(<Poster event={event} {...props} />).container.innerHTML

describe('афиша мероприятия', () => {
  it('для одного мероприятия всегда одна и та же', () => {
    expect(markup(ev())).toBe(markup(ev()))
  })

  it('для разных мероприятий и форматов различается', () => {
    expect(markup(ev({ id: 8 }))).not.toBe(markup(ev()))
    expect(markup(ev({ type: 'meeting' }))).not.toBe(markup(ev()))
  })

  it('скрыта от скринридеров и не требует тегов', () => {
    const { container } = render(<Poster event={{ id: 1, type: 'conference' }} />)
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelectorAll('svg rect').length).toBeGreaterThan(0)
  })

  it('показывает обложку организатора, если есть https-ссылка, а в шапке рисует свою', () => {
    const withCover = ev({ coverUrl: 'https://example.com/a.png' })
    expect(render(<Poster event={withCover} />).container.querySelector('img')).not.toBeNull()
    expect(render(<Poster event={withCover} generatedOnly />).container.querySelector('svg')).not.toBeNull()
  })
})

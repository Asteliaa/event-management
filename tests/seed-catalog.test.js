// Каталог демо-мероприятий scripts/seed-events.js: объем, уникальность и допустимые значения
const { ROWS } = require('../scripts/seed-events')

describe('демо-каталог seed', () => {
  it('84 мероприятия с уникальными названиями, все пять категорий и три формата', () => {
    expect(ROWS).toHaveLength(84)
    expect(new Set(ROWS.map((r) => r[2])).size).toBe(84)
    expect(new Set(ROWS.map((r) => r[1]))).toEqual(new Set(['it', 'biz', 'design', 'edu', 'career']))
    expect(new Set(ROWS.map((r) => r[0]))).toEqual(new Set(['c', 'w', 'm']))
    expect(ROWS.some((r) => r[7] === 'o')).toBe(true)
    expect(ROWS.some((r) => r[7].startsWith('h:'))).toBe(true)
    expect(ROWS.some((r) => r[3] === 'we') && ROWS.some((r) => r[3] === 'wd')).toBe(true)
  })

  it('значения укладываются в ограничения модели', () => {
    for (const [, , title, when, hour, hours, capacity, place, taken, tags, description] of ROWS) {
      expect(title.length).toBeLessThanOrEqual(150)
      expect(['wd', 'we']).toContain(when)
      expect(hour + hours).toBeLessThan(24)
      expect(capacity).toBeGreaterThanOrEqual(taken)
      expect(taken).toBeLessThanOrEqual(43)
      expect(place === 'o' || place.replace('h:', '').includes('|')).toBe(true)
      expect(tags.length).toBeGreaterThan(0)
      expect(description.length).toBeGreaterThan(40)
    }
  })
})

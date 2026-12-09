// Набор для оценки помощника (npm run assistant:eval): структура и состав эталонных случаев
const { cases } = require('./assistant/eval.json')

const COUNTS = { simple: 15, synonyms_typos: 10, vague: 8, multi_turn: 4, offtopic: 3 }

describe('Эталон оценки помощника', () => {
  it('40 случаев с нужным составом групп', () => {
    expect(cases).toHaveLength(40)
    const counts = {}
    cases.forEach((c) => { counts[c.group] = (counts[c.group] || 0) + 1 })
    expect(counts).toEqual(COUNTS)
  })

  it('номера уникальны, последнее сообщение от пользователя, действия допустимы', () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(40)
    cases.forEach((c) => {
      expect(c.messages.at(-1).role).toBe('user')
      expect(c.messages.length).toBeLessThanOrEqual(6)
      expect(['search', 'clarify', 'offtopic']).toContain(c.expect.action)
      expect(Boolean(c.expect.filters)).toBe(c.expect.action === 'search')
    })
  })

  it('многоходовые случаи содержат реплики помощника', () => {
    cases.filter((c) => c.group === 'multi_turn').forEach((c) => {
      expect(c.messages.some((m) => m.role === 'assistant')).toBe(true)
    })
  })
})

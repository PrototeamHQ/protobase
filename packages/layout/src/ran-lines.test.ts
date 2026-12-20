import { describe, expect, it } from 'vitest'
import { isRan, ranLine } from './ran-lines'

const answered = (merged: boolean) => (path: string) => ({ '@data.merge.merged': merged, '@data.merge.number': 42, title: 'Promote' })[path]

describe('ranLine', () => {
  const ran = [
    { when: '@data.merge.merged', text: 'Merged #{{@data.merge.number}}: promoting now.' },
    { text: 'Not merged: {{title}} waits for its checks.' },
  ]

  it('says the first line whose condition holds on what the call answered', () => {
    expect(ranLine(ran, answered(true))).toBe('Merged #42: promoting now.')
    expect(ranLine(ran, answered(false))).toBe('Not merged: Promote waits for its checks.')
  })

  it('fills a single line, and says none where no line holds', () => {
    expect(ranLine('Done with {{title}}', answered(true))).toBe('Done with Promote')
    expect(ranLine([{ when: '@data.merge.merged', text: 'Merged' }], answered(false))).toBeUndefined()
  })

  it('takes a line or lines of text, each with a condition that parses', () => {
    expect(isRan('Done')).toBe(true)
    expect(isRan(ran)).toBe(true)
    expect(isRan([])).toBe(false)
    expect(isRan([{ when: 'merged ==', text: 'x' }])).toBe(false)
    expect(isRan([{ text: 'x', tone: 'plain' }])).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { isTextLines, lineOf } from './text-lines'

const answered = (merged: boolean) => (path: string) => ({ '@data.merge.merged': merged, '@data.merge.number': 42, title: 'Promote' })[path]

describe('lineOf', () => {
  const ran = [
    { when: '@data.merge.merged', text: 'Merged #{{@data.merge.number}}: promoting now.' },
    { text: 'Not merged: {{title}} waits for its checks.' },
  ]

  it('says the first line whose condition holds on what the call answered', () => {
    expect(lineOf(ran, answered(true))).toBe('Merged #42: promoting now.')
    expect(lineOf(ran, answered(false))).toBe('Not merged: Promote waits for its checks.')
  })

  it('fills a single line, and says none where no line holds', () => {
    expect(lineOf('Done with {{title}}', answered(true))).toBe('Done with Promote')
    expect(lineOf([{ when: '@data.merge.merged', text: 'Merged' }], answered(false))).toBeUndefined()
  })

  it('takes a line or lines of text, each with a condition that parses', () => {
    expect(isTextLines('Done')).toBe(true)
    expect(isTextLines(ran)).toBe(true)
    expect(isTextLines([])).toBe(false)
    expect(isTextLines([{ when: 'merged ==', text: 'x' }])).toBe(false)
    expect(isTextLines([{ text: 'x', tone: 'plain' }])).toBe(false)
  })
})

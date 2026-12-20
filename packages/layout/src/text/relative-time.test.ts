import { describe, expect, it } from 'vitest'
import { relativeTimeText } from './relative-time'

describe('relativeTimeText', () => {
  it('words how long ago in full, or in the locale’s short words', () => {
    expect(relativeTimeText(300, 'en')).toBe('5 minutes ago')
    expect(relativeTimeText(300, 'en', 'short')).toBe('5 min. ago')
    expect(relativeTimeText(10, 'en', 'short')).toBe('now')
  })
})

import { describe, expect, it } from 'vitest'
import { relativeTimeText } from './relative-time'

describe('relativeTimeText', () => {
  it('words how long ago in full, or in the same short words wherever it runs', () => {
    expect(relativeTimeText(300, 'en')).toBe('5 minutes ago')
    expect(relativeTimeText(10, 'en', 'short')).toBe('just now')
    expect(relativeTimeText(12 * 60, 'en', 'short')).toBe('12 min ago')
    expect(relativeTimeText(3 * 3600 + 5, 'en', 'short')).toBe('3 h ago')
    expect(relativeTimeText(30 * 3600, 'en', 'short')).toBe('yesterday')
    expect(relativeTimeText(3 * 86_400, 'en', 'short')).toBe('3 days ago')
    expect(relativeTimeText(-12 * 60, 'en', 'short')).toBe('in 12 min')
    expect(relativeTimeText(-30 * 3600, 'en', 'short')).toBe('tomorrow')
  })
})

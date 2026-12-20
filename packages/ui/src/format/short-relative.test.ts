import { describe, expect, it } from 'vitest'
import { formatRelativeTime, formatShortRelative } from './date'

describe('formatShortRelative', () => {
  it('says how long ago in the narrow words people use, the same however the browser words relative times', () => {
    expect(formatShortRelative(20)).toBe('just now')
    expect(formatShortRelative(12 * 60)).toBe('12 min ago')
    expect(formatShortRelative(3 * 3600)).toBe('3 h ago')
    expect(formatShortRelative(30 * 3600)).toBe('yesterday')
    expect(formatShortRelative(2 * 86_400)).toBe('2 days ago')
    expect(formatShortRelative(-5 * 60)).toBe('in 5 min')
    expect(formatRelativeTime(12 * 60, 'short')).toBe('12 min ago')
  })
})

import { describe, expect, it } from 'vitest'
import { durationText } from './duration-format'

describe('the duration format', () => {
  it('writes milliseconds in their largest unit', () => {
    expect(durationText(850, 'en')).toBe('850 ms')
    expect(durationText(1_800, 'en')).toBe('1.8 s')
    expect(durationText(1_000, 'en')).toBe('1 s')
    expect(durationText(42_400, 'en')).toBe('42 s')
    expect(durationText(125_000, 'en')).toBe('2 min 5 s')
    expect(durationText(120_000, 'en')).toBe('2 min')
    expect(durationText(3_840_000, 'en')).toBe('1 h 4 min')
    expect(durationText(119_700, 'en')).toBe('2 min')
  })

  it('follows the locale, and writes what is no number as it is', () => {
    expect(durationText(1_800, 'nl')).toBe('1,8 s')
    expect(durationText('2500', 'en')).toBe('2.5 s')
    expect(durationText('soon', 'en')).toBe('soon')
    expect(durationText(-1_500, 'en')).toBe('-1.5 s')
  })
})

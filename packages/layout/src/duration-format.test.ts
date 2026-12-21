import { describe, expect, it } from 'vitest'
import { durationText, secondsText, timeSpanText } from './duration-format'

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

  it('carries a value that rounds up into the next unit', () => {
    expect(durationText(999.7, 'en')).toBe('1 s')
    expect(durationText(9_970, 'en')).toBe('10 s')
    expect(durationText(59_999, 'en')).toBe('1 min')
    expect(durationText(3_599_999, 'en')).toBe('1 h')
  })

  it('follows the locale, and writes what is no number as it is', () => {
    expect(durationText(1_800, 'nl')).toBe('1,8 s')
    expect(durationText('2500', 'en')).toBe('2.5 s')
    expect(durationText('soon', 'en')).toBe('soon')
    expect(durationText(-1_500, 'en')).toBe('-1.5 s')
  })
})

describe('the seconds format', () => {
  it('writes milliseconds in seconds with one decimal, however long', () => {
    expect(secondsText(125_000, 'en')).toBe('125.0 s')
    expect(secondsText(850, 'en')).toBe('0.9 s')
    expect(secondsText(3_840_000, 'en')).toBe('3,840.0 s')
    expect(secondsText('1800', 'nl')).toBe('1,8 s')
    expect(secondsText('soon', 'en')).toBe('soon')
  })

  it('is chosen by the field format beside duration', () => {
    expect([timeSpanText('duration', 125_000, 'en'), timeSpanText('seconds', 125_000, 'en'), timeSpanText('bytes', 125_000, 'en')]).toEqual(['2 min 5 s', '125.0 s', undefined])
  })
})

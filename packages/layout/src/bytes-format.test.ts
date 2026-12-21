import { describe, expect, it } from 'vitest'
import { bytesText, byteUnitsOf, exactBytesText } from './bytes-format'

describe('bytesText', () => {
  it('writes a count in the largest binary unit it fills, one decimal below ten of it', () => {
    expect(bytesText('1610612736', 'en')).toBe('1.5 GiB')
    expect(bytesText(10 * 1024 ** 2, 'en')).toBe('10 MiB')
    expect(bytesText(1536, 'nl')).toBe('1,5 KiB')
    // A whole amount below ten keeps its decimal, as one with a fraction shows it
    expect(bytesText(1024 ** 3, 'en')).toBe('1.0 GiB')
    expect(bytesText(3 * 1024 ** 3, 'nl')).toBe('3,0 GiB')
  })

  it('carries an amount that rounds up into the next unit, or to ten', () => {
    expect(bytesText(1048575, 'en')).toBe('1.0 MiB')
    expect(bytesText(1024 ** 3 - 1, 'en')).toBe('1.0 GiB')
    expect(bytesText(Math.round(9.97 * 1024), 'en')).toBe('10 KiB')
    expect(bytesText(999_999, 'en', 'decimal')).toBe('1.0 MB')
  })

  it('writes a count in decimal units of 1000 when asked, by the same rule', () => {
    expect(bytesText(1_500, 'en', 'decimal')).toBe('1.5 KB')
    expect(bytesText(12_300_000, 'en', 'decimal')).toBe('12 MB')
    expect(bytesText('1250000000', 'nl', 'decimal')).toBe('1,3 GB')
    expect(bytesText(1_000_000_000, 'en', 'decimal')).toBe('1.0 GB')
    expect(bytesText(999, 'en', 'decimal')).toBe('999 bytes')
  })

  it('takes its units from the field format', () => {
    expect([byteUnitsOf('bytes'), byteUnitsOf('decimal-bytes'), byteUnitsOf('duration'), byteUnitsOf(undefined)]).toEqual(['binary', 'decimal', undefined, undefined])
  })

  it('writes a count below a KiB in words', () => {
    expect(bytesText(512, 'en')).toBe('512 bytes')
    expect(bytesText('1', 'en')).toBe('1 byte')
  })

  it('keeps the sign of a negative count, and writes a value that is no whole number as it is', () => {
    expect(bytesText(-2048, 'en')).toBe('-2.0 KiB')
    expect(bytesText('soon', 'en')).toBe('soon')
    expect(bytesText(1.5, 'en')).toBe('1.5')
  })
})

describe('exactBytesText', () => {
  it('gives the exact count of a bigint, beyond what a number holds', () => {
    expect(exactBytesText('9007199254740993', 'en')).toBe('9,007,199,254,740,993 bytes')
    expect(exactBytesText('x', 'en')).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { formatFieldMoment, formatMoment } from './slot-time'

const at = new Date('2026-12-20T13:30:05Z')

describe('formatMoment', () => {
  it('writes the moment as the clock reads in the zone', () => {
    expect(formatMoment(at, 'date', 'Europe/Amsterdam')).toBe('2026-12-20')
    expect(formatMoment(at, 'time', 'Europe/Amsterdam')).toBe('14:30')
    expect(formatMoment(at, 'datetime', 'America/New_York')).toBe('2026-12-20 08:30')
    expect(formatMoment(at, 'iso', 'Europe/Amsterdam')).toBe('2026-12-20T14:30:05+01:00')
    expect(formatMoment(at, 'iso', 'UTC')).toBe('2026-12-20T13:30:05Z')
  })

  it('writes the day, the month in three letters and the time in words with short', () => {
    expect(formatMoment(at, 'short', 'Europe/Amsterdam')).toBe('20 Dec, 14:30')
    expect(formatMoment(new Date('2026-09-03T07:02:00Z'), 'short', 'UTC')).toBe('3 Sep, 07:02')
    expect(formatMoment(new Date('2026-12-31T23:30:00Z'), 'short', 'Asia/Tokyo')).toBe('1 Jan, 08:30')
  })

  it('turns the date over where the zone is past midnight', () => {
    expect(formatMoment(new Date('2026-12-20T23:30:00Z'), 'datetime', 'Asia/Tokyo')).toBe('2026-12-21 08:30')
    expect(formatMoment(new Date('2026-12-20T00:15:00Z'), 'date', 'America/Los_Angeles')).toBe('2026-12-19')
  })
})

describe('formatFieldMoment', () => {
  it("writes a timestamp in the zone, and a date as it is", () => {
    expect(formatFieldMoment('2026-07-01T22:00:00Z', 'timestamp', 'datetime', 'Europe/Amsterdam')).toBe('2026-07-02 00:00')
    expect(formatFieldMoment('2026-07-01', 'date', 'date', 'Asia/Tokyo')).toBe('2026-07-01')
    expect(formatFieldMoment('2026-12-20T13:02:00Z', 'timestamp', 'short', 'Europe/Amsterdam')).toBe('20 Dec, 14:02')
  })

  it('writes nothing for no moment', () => {
    expect(formatFieldMoment(null, 'timestamp', 'date', 'UTC')).toBeUndefined()
    expect(formatFieldMoment('soon', 'timestamp', 'date', 'UTC')).toBeUndefined()
    expect(formatFieldMoment('2026-07-01', 'date', 'time', 'UTC')).toBeUndefined()
    expect(formatFieldMoment('2026-07-01', 'date', 'short', 'UTC')).toBeUndefined()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { dateRangeText } from './date-range-format'

const input = { now: 0, relative: String }
const short = { locales: 'en-GB', options: { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' } }
const us = { locales: 'en-US', options: { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }, sameYear: { month: 'long', day: 'numeric', timeZone: 'UTC' }, separator: ' - ' }

describe('dateRangeText', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('joins both ends with an en dash between spaces', () => {
    expect(dateRangeText('2026-10-19', '2026-10-23', short, input)).toBe('19 Oct 2026 – 23 Oct 2026')
  })

  it('writes a period of one day once', () => {
    expect(dateRangeText('2026-10-19', '2026-10-19', short, input)).toBe('19 Oct 2026')
    expect(dateRangeText('2026-10-30', '2026-10-30', us, input)).toBe('October 30, 2026')
  })

  it("writes the first end in sameYear's options within one year, and in full across two", () => {
    expect(dateRangeText('2026-10-26', '2026-10-30', us, input)).toBe('October 26 - October 30, 2026')
    expect(dateRangeText('2026-12-28', '2027-01-03', us, input)).toBe('December 28, 2026 - January 3, 2027')
  })

  it('compares the years of date-only ends in UTC when no options name a time zone, as it writes them', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    const sameYear = { month: 'long', day: 'numeric', timeZone: 'UTC' }
    expect(dateRangeText('2026-12-31', '2027-01-01', { locales: 'en-US', sameYear }, input)).toBe('12/31/2026 – 1/1/2027')
    expect(dateRangeText('2026-01-01', '2026-01-02', { locales: 'en-US', sameYear }, input)).toBe('January 1 – 1/2/2026')
  })

  it("writes the first end in the ends' time zone when sameYear names none", () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    const sameYear = { month: 'long', day: 'numeric' }
    expect(dateRangeText('2026-10-26', '2026-10-30', { locales: 'en-US', sameYear }, input)).toBe('October 26 – 10/30/2026')
    expect(dateRangeText('2026-10-26', '2026-10-30', { ...us, sameYear }, input)).toBe('October 26 - October 30, 2026')
    expect(dateRangeText('2026-10-26', '2026-10-30', { ...us, sameYear: { ...sameYear, timeZone: 'America/Los_Angeles' } }, input)).toBe('October 25 - October 30, 2026')
  })

  it("compares years, and writes the first end, in the options' calendar", () => {
    const hebrew = { locales: 'en-US', options: { dateStyle: 'long', calendar: 'hebrew', timeZone: 'UTC' }, sameYear: { month: 'long', day: 'numeric' } }
    expect(dateRangeText('2026-09-10', '2026-09-15', hebrew, input)).toBe('28 Elul 5786 – 4 Tishri 5787')
    expect(dateRangeText('2026-09-15', '2026-09-16', hebrew, input)).toBe('4 Tishri – 5 Tishri 5787')
  })

  it('writes the one end that has a date', () => {
    expect(dateRangeText('2026-10-19', null, short, input)).toBe('19 Oct 2026')
    expect(dateRangeText(undefined, '2026-10-23', short, input)).toBe('23 Oct 2026')
  })
})

import { describe, expect, it } from 'vitest'
import { countingLimiter } from '../limits/testing/counting-limiter'
import { entriesPerMinute, guestLimits, pollsPerMinute, refusalsPerMinute } from './guest-limits'

describe("the lobby's limits", () => {
  it('let an address enter a few times a minute, counted under its own key', async () => {
    const { limiter, keys } = countingLimiter()
    const limits = guestLimits(limiter)
    for (let i = 0; i < entriesPerMinute; i++) expect(await limits.enter('1.2.3.4')).toBe(true)
    expect(await limits.enter('1.2.3.4')).toBe(false)
    expect(await limits.enter('5.6.7.8')).toBe(true)
    expect(new Set(keys)).toEqual(new Set(['calls-entries|1.2.3.4', 'calls-entries|5.6.7.8']))
  })

  it('block an address that sent too many refused tokens', async () => {
    const limits = guestLimits(countingLimiter().limiter)
    for (let i = 0; i < refusalsPerMinute - 1; i++) await limits.refused('1.2.3.4')
    expect(await limits.blocked('1.2.3.4')).toBe(false)
    await limits.refused('1.2.3.4')
    expect(await limits.blocked('1.2.3.4')).toBe(true)
    expect(await limits.blocked('5.6.7.8')).toBe(false)
  })

  it('let a guest ask after their wait about once a second', async () => {
    const limits = guestLimits(countingLimiter().limiter)
    for (let i = 0; i < pollsPerMinute; i++) expect(await limits.poll('g')).toBe(true)
    expect(await limits.poll('g')).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { memorySingleUse } from '../limits/testing/memory-single-use'
import { dpopReplays } from './dpop-replays'

describe('dpopReplays', () => {
  it('reserves a proof once until it expires, for every store over the same keys', async () => {
    let at = 0
    const used = memorySingleUse(() => at)
    const reservation = { key: 'proof', expiresAt: new Date(60_000), now: new Date(0) }
    expect(await dpopReplays(used).reserve(reservation)).toBe(true)
    expect(await dpopReplays(used).reserve(reservation)).toBe(false)
    expect(await dpopReplays(used).reserve({ ...reservation, key: 'another' })).toBe(true)
    at = 60_000
    expect(await dpopReplays(used).reserve(reservation)).toBe(true)
  })
})

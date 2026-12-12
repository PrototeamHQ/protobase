import { describe, expect, it } from 'vitest'
import { logoutsOf } from './backchannel-logout'

describe('logoutsOf', () => {
  it('is none for a session that expired, without reading its origins', async () => {
    const now = new Date('2026-08-01T00:00:00Z')
    const unread = { options: {} } as never
    expect(await logoutsOf(unread, { id: 'session', expiresAt: now }, now)).toEqual([])
  })
})

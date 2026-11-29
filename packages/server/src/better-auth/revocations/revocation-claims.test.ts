import { describe, expect, it } from 'vitest'
import type { StoreSql } from '../store/store-sql'
import { revocationClaims } from './revocation-claims'

// The store is only passed on to the read of the user's latest revocation, which the test gives.
const store = {} as StoreSql
const now = Date.parse('2026-08-01T12:00:00Z')

describe('revocationClaims', () => {
  it('ends the token with its session when that comes first, and names the staff member of a staff session', async () => {
    const claims = await revocationClaims(store, { id: 's1', userId: 'ana', expiresAt: new Date(now + 60_000), impersonatedBy: 'staff-1' }, 900, now, async () => 7)
    expect(claims).toEqual({ iat: now / 1000, exp: now / 1000 + 60, rev: 7, act: { sub: 'staff-1' } })
    const own = await revocationClaims(store, { id: 's1', userId: 'ana', expiresAt: new Date(now + 3_600_000), impersonatedBy: null }, 900, now, async () => 0)
    expect(own).toEqual({ iat: now / 1000, exp: now / 1000 + 900, rev: 0 })
  })
})

import { describe, expect, it } from 'vitest'
import type { AuthContext } from '../organizations/store'
import type { RevocationList, RevocationStanding } from './revocation-list'
import { revocationStanding } from './revocation-standing'

// A list that answers `answer`, and a context whose store no check here reads.
const listOf = (answer: RevocationStanding): RevocationList => ({ standing: async () => answer })
const context = { internalAdapter: {} } as unknown as AuthContext
const claims = { userId: 'ana', sessionId: 's1', roles: ['sales'] }

describe('revocationStanding', () => {
  it("answers a standing token's sign-in and organization role from its claims", async () => {
    const standing = await revocationStanding(listOf('standing'), context, { rev: 1, iat: 1, org_role: 'admin' }, { ...claims, organizationId: 'o1' }, true)
    expect(standing).toMatchObject({ signIn: { session: 's1', staff: false }, organizationRole: 'admin' })
    expect(typeof standing!.signIn!.strongAt).toBe('function')
    expect(await revocationStanding(listOf('standing'), context, { rev: 1, iat: 1, org_role: 'admin' }, claims, false)).toEqual({ signIn: expect.objectContaining({ session: 's1' }) })
  })

  it('takes a token whose act claim names a staff member for a staff sign-in, and one without sid for none', async () => {
    expect(await revocationStanding(listOf('standing'), context, { rev: 1, iat: 1, act: { sub: 'staff-1' } }, claims, false)).toEqual({ signIn: { session: 's1', staff: true } })
    expect(await revocationStanding(listOf('standing'), context, { rev: 1, iat: 1 }, { userId: 'ana', roles: [] }, false)).toEqual({ signIn: undefined })
  })

  it('refuses a revoked token with a 401', async () => {
    await expect(revocationStanding(listOf('revoked'), context, { rev: 1, iat: 1 }, claims, false)).rejects.toMatchObject({ status: 401 })
  })

  it('leaves the store to tell for a token without rev or iat, or while the revocations are untracked', async () => {
    expect(await revocationStanding(listOf('revoked'), context, {}, claims, false)).toBeUndefined()
    expect(await revocationStanding(listOf('revoked'), context, { rev: 1 }, claims, false)).toBeUndefined()
    expect(await revocationStanding(listOf('untracked'), context, { rev: 1, iat: 1 }, claims, false)).toBeUndefined()
  })
})

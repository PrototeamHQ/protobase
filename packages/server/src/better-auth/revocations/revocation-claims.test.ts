import { describe, expect, it } from 'vitest'
import type { AuthContext } from '../organizations/store'
import type { StoreSql } from '../store/store-sql'
import { revocationClaims } from './revocation-claims'

const now = Date.parse('2026-08-01T12:00:00Z')

// A store whose rows the test gives, logging each read in order with the read of `rev`.
const setup = (rows: Record<string, Record<string, unknown> | null>) => {
  const reads: string[] = []
  const adapter = {
    findOne: async ({ model }: { model: string }) => {
      reads.push(model)
      return rows[model] ?? null
    },
  } as unknown as AuthContext['adapter']
  const revision = async (_store: StoreSql, userId: string) => {
    reads.push(`rev of ${userId}`)
    return 7
  }
  const issue = (lifetime = 900) => revocationClaims({ store: {} as StoreSql, adapter }, { id: 's1', userId: 'ana' }, lifetime, now, revision)
  return { reads, issue }
}

const ana = { id: 'ana', email: 'ana@example.com', role: 'sales' }

describe('revocationClaims', () => {
  it('reads rev before the session and the user, and makes the claims of the rows read after it', async () => {
    const { reads, issue } = setup({ session: { id: 's1', userId: 'ana', expiresAt: new Date(now + 3_600_000), activeRole: 'sales' }, user: ana })
    const issued = await issue()
    expect(reads).toEqual(['rev of ana', 'session', 'user'])
    expect(issued).toMatchObject({ session: { activeRole: 'sales' }, user: ana, claims: { iat: now / 1000, exp: now / 1000 + 900, rev: 7 } })
    expect(issued.claims).not.toHaveProperty('act')
  })

  it('ends the token with its session when that comes first, and names the staff member of a staff session', async () => {
    const { issue } = setup({ session: { id: 's1', userId: 'ana', expiresAt: new Date(now + 60_000), impersonatedBy: 'staff-1' }, user: ana })
    expect((await issue()).claims).toEqual({ iat: now / 1000, exp: now / 1000 + 60, rev: 7, act: { sub: 'staff-1' } })
  })

  it('issues nothing for a session that ended or is no longer theirs, or a user who is gone', async () => {
    await expect(setup({ session: null, user: ana }).issue()).rejects.toMatchObject({ statusCode: 401 })
    await expect(setup({ session: { id: 's1', userId: 'bob', expiresAt: new Date(now + 60_000) }, user: ana }).issue()).rejects.toMatchObject({ statusCode: 401 })
    await expect(setup({ session: { id: 's1', userId: 'ana', expiresAt: new Date(now) }, user: ana }).issue()).rejects.toMatchObject({ statusCode: 401 })
    await expect(setup({ session: { id: 's1', userId: 'ana', expiresAt: new Date(now + 60_000) }, user: null }).issue()).rejects.toMatchObject({ statusCode: 401 })
  })

  it('issues nothing for a user banned now, and a token again once a timed ban has ended', async () => {
    const session = { id: 's1', userId: 'ana', expiresAt: new Date(now + 60_000) }
    await expect(setup({ session, user: { ...ana, banned: true, banExpires: null } }).issue()).rejects.toMatchObject({ statusCode: 401 })
    await expect(setup({ session, user: { ...ana, banned: true, banExpires: new Date(now + 1000) } }).issue()).rejects.toMatchObject({ statusCode: 401 })
    expect((await setup({ session, user: { ...ana, banned: true, banExpires: new Date(now - 1000) } }).issue()).claims.rev).toBe(7)
  })
})

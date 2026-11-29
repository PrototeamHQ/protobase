import { describe, expect, it, vi } from 'vitest'
import { revocationList } from './revocation-list'
import { revocationKeptSeconds } from './revocation-names'
import type { Revocation, RevocationsRead } from './revocation-reads'

const at = new Date('2026-08-01T12:00:00Z')
const entry = (id: number, userId: string, sessionId: string | null = null, revokedAt = at): Revocation => ({ id, userId, sessionId, revokedAt })
// A token issued an hour after the entries, long after any of them could still commit.
const issuedAt = at.getTime() / 1000 + 60 * 60

// A table of revocations the list reads, on a clock the test moves.
const setup = (entries: Revocation[] = [], userTrigger = true) => {
  const table = { entries, userTrigger }
  let clock = at.getTime()
  const read = vi.fn(async (after: number): Promise<RevocationsRead> => ({ userTrigger: table.userTrigger, entries: table.entries.filter((one) => one.id > after) }))
  const report = vi.fn()
  const list = revocationList({ read, report, now: () => clock })
  return { table, read, report, list, tick: (ms: number) => (clock += ms) }
}

describe('revocationList', () => {
  it("refuses a token issued before its session's or its user's latest revocation, and only those", async () => {
    const { list } = setup([entry(3, 'ana', 's1'), entry(5, 'bob')])
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 2, issuedAt })).toBe('revoked')
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 3, issuedAt })).toBe('standing')
    // Signing out one session leaves the user's other sessions working.
    expect(await list.standing({ userId: 'ana', sessionId: 's2', rev: 0, issuedAt })).toBe('standing')
    expect(await list.standing({ userId: 'bob', sessionId: 's9', rev: 4, issuedAt })).toBe('revoked')
    expect(await list.standing({ userId: 'bob', rev: 4, issuedAt })).toBe('revoked')
    expect(await list.standing({ userId: 'bob', rev: 5, issuedAt })).toBe('standing')
  })

  it('leaves the store to tell for a token issued just after an entry its rev counts, which may have committed later', async () => {
    const seconds = at.getTime() / 1000
    // Ids are taken before commit: session s1's end took 10, then another entry of Ana's took 11 and committed, and a
    // token for s1, whose row was still there, took rev 11; 10 committed after.
    const { list } = setup([entry(11, 'ana', 's2'), entry(10, 'ana', 's1')])
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 11, issuedAt: seconds })).toBe('untracked')
    // A role change that committed after the issue read the user's role, and before it read rev.
    const changed = setup([entry(12, 'bob')])
    expect(await changed.list.standing({ userId: 'bob', sessionId: 's9', rev: 12, issuedAt: seconds + 1 })).toBe('untracked')
    // An entry of another session, or one the margin puts before the token's issue, leaves it to the list.
    expect(await list.standing({ userId: 'ana', sessionId: 's3', rev: 11, issuedAt: seconds })).toBe('standing')
    expect(await changed.list.standing({ userId: 'bob', rev: 12, issuedAt: seconds + 6 * 60 + 1 })).toBe('standing')
  })

  it('reads once before the first check, then again in the background after a second, from the last id it read', async () => {
    const { table, read, list, tick } = setup([entry(1, 'ana')])
    await list.standing({ userId: 'ana', rev: 1, issuedAt })
    await list.standing({ userId: 'ana', rev: 1, issuedAt })
    expect(read.mock.calls).toEqual([[0]])
    table.entries.push(entry(2, 'ana'))
    tick(1001)
    // The check that starts the read answers from the copy it has; the next one sees the new entry.
    expect(await list.standing({ userId: 'ana', rev: 1, issuedAt })).toBe('standing')
    expect(await list.standing({ userId: 'ana', rev: 1, issuedAt })).toBe('revoked')
    expect(read.mock.calls).toEqual([[0], [1]])
  })

  it('waits for a read when its copy is older than two seconds, as after a quiet spell', async () => {
    const { table, read, list, tick } = setup()
    await list.standing({ userId: 'ana', rev: 0, issuedAt })
    table.entries.push(entry(1, 'ana'))
    tick(2001)
    expect(await list.standing({ userId: 'ana', rev: 0, issuedAt })).toBe('revoked')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('shares one read among checks at once', async () => {
    const { read, list } = setup()
    await Promise.all([list.standing({ userId: 'ana', rev: 0, issuedAt }), list.standing({ userId: 'bob', rev: 0, issuedAt })])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('answers untracked while the user table has no trigger that writes revocations', async () => {
    const { list } = setup([entry(1, 'ana')], false)
    expect(await list.standing({ userId: 'ana', rev: 0, issuedAt })).toBe('untracked')
  })

  it('fails a check before its first read, and after one keeps its copy and reports a failed read', async () => {
    const { table, read, report, list, tick } = setup([entry(1, 'ana')])
    read.mockRejectedValueOnce(new Error('database down'))
    await expect(list.standing({ userId: 'ana', rev: 0, issuedAt })).rejects.toThrow('database down')
    expect(await list.standing({ userId: 'ana', rev: 0, issuedAt })).toBe('revoked')
    table.entries.push(entry(2, 'bob'))
    read.mockRejectedValueOnce(new Error('database down'))
    tick(2001)
    expect(await list.standing({ userId: 'bob', rev: 0, issuedAt })).toBe('standing')
    expect(report).toHaveBeenCalledWith(new Error('database down'))
  })

  it('forgets an entry once every token it refuses has expired', async () => {
    const { list, tick } = setup([entry(1, 'ana')])
    expect(await list.standing({ userId: 'ana', rev: 0, issuedAt })).toBe('revoked')
    tick(revocationKeptSeconds * 1000 + 1)
    expect(await list.standing({ userId: 'ana', rev: 0, issuedAt })).toBe('standing')
  })
})

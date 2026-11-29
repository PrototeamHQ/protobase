import { describe, expect, it, vi } from 'vitest'
import { revocationList } from './revocation-list'
import { revocationKeptSeconds } from './revocation-names'
import { lateCommitSeconds, type Revocation, type RevocationsCursor, type RevocationsRead } from './revocation-reads'

const at = new Date('2026-08-01T12:00:00Z')

// A table of revocations the list reads, on a clock the test moves, which the database's clock follows. `commit` adds
// an entry at the user's revision, its id the next one unless given, as entries take their ids and times as their
// transactions commit.
const setup = (userTrigger = true) => {
  const entries: Revocation[] = []
  let clock = at.getTime()
  const table = {
    userTrigger,
    commit: (userId: string, rev: number, sessionId: string | null = null, id = entries.length + 1, revokedAt = new Date(clock)) => entries.push({ id, userId, sessionId, rev, revokedAt }),
  }
  const late = ({ at: before }: RevocationsCursor, entry: Revocation) => before !== undefined && entry.revokedAt.getTime() > Date.parse(before) - lateCommitSeconds * 1000
  const read = vi.fn(async (cursor: RevocationsCursor): Promise<RevocationsRead> => ({
    userTrigger: table.userTrigger,
    at: new Date(clock).toISOString(),
    entries: entries.filter((one) => one.id > cursor.after || late(cursor, one)),
  }))
  const report = vi.fn()
  const list = revocationList({ read, report, now: () => clock })
  return { table, read, report, list, tick: (ms: number) => (clock += ms) }
}

describe('revocationList', () => {
  it("refuses a token issued at a revision below its session's or its user's latest entry, and only those", async () => {
    const { table, list } = setup()
    table.commit('ana', 3, 's1')
    table.commit('bob', 5)
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 2 })).toBe('revoked')
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 3 })).toBe('standing')
    // Signing out one session leaves the user's other sessions working, though it raised the user's revision.
    expect(await list.standing({ userId: 'ana', sessionId: 's2', rev: 0 })).toBe('standing')
    expect(await list.standing({ userId: 'bob', sessionId: 's9', rev: 4 })).toBe('revoked')
    expect(await list.standing({ userId: 'bob', rev: 4 })).toBe('revoked')
    expect(await list.standing({ userId: 'bob', rev: 5 })).toBe('standing')
  })

  it('keeps the highest revision of a user, whatever order the entries come in', async () => {
    const { table, list } = setup()
    table.commit('ana', 7)
    table.commit('ana', 6)
    expect(await list.standing({ userId: 'ana', rev: 6 })).toBe('revoked')
    expect(await list.standing({ userId: 'ana', rev: 7 })).toBe('standing')
  })

  it('reads an entry with a lower id that commits after a read saw a higher one, however long the list waited', async () => {
    const { table, list, tick } = setup()
    // Ana's entry took id 1 as its commit began, Bob's id 2 committed first, and a read took Bob's.
    table.commit('bob', 1, null, 2)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
    table.commit('ana', 1, null, 1, new Date(at.getTime() - 10))
    tick(10 * 60 * 1000)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
  })

  it('reads once before the first check, then again in the background after a second, from the last id it read', async () => {
    const { table, read, list, tick } = setup()
    table.commit('ana', 1)
    await list.standing({ userId: 'ana', rev: 1 })
    await list.standing({ userId: 'ana', rev: 1 })
    expect(read.mock.calls).toEqual([[{ after: 0 }]])
    table.commit('ana', 2)
    tick(1001)
    // The check that starts the read answers from the copy it has; the next one sees the new entry.
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('standing')
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('revoked')
    expect(read.mock.calls).toEqual([[{ after: 0 }], [{ after: 1, at: at.toISOString() }]])
  })

  it('waits for a read when its copy is older than two seconds, as after a quiet spell', async () => {
    const { table, read, list, tick } = setup()
    await list.standing({ userId: 'ana', rev: 0 })
    table.commit('ana', 1)
    tick(2001)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('shares one read among checks at once', async () => {
    const { read, list } = setup()
    await Promise.all([list.standing({ userId: 'ana', rev: 0 }), list.standing({ userId: 'bob', rev: 0 })])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('answers untracked while the user table has no trigger that writes revocations', async () => {
    const { table, list } = setup(false)
    table.commit('ana', 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('untracked')
  })

  it('fails a check before its first read, and after one keeps its copy and reports a failed read', async () => {
    const { table, read, report, list, tick } = setup()
    table.commit('ana', 1)
    read.mockRejectedValueOnce(new Error('database down'))
    await expect(list.standing({ userId: 'ana', rev: 0 })).rejects.toThrow('database down')
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    table.commit('bob', 1)
    read.mockRejectedValueOnce(new Error('database down'))
    tick(2001)
    expect(await list.standing({ userId: 'bob', rev: 0 })).toBe('standing')
    expect(report).toHaveBeenCalledWith(new Error('database down'))
  })

  it('forgets an entry once every token it refuses has expired', async () => {
    const { table, list, tick } = setup()
    table.commit('ana', 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    tick(revocationKeptSeconds * 1000 + 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
  })
})

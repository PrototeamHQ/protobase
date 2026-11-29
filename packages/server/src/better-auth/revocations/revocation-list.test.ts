import { describe, expect, it, vi } from 'vitest'
import { revocationList } from './revocation-list'
import { revocationKeptSeconds } from './revocation-names'
import type { Revocation, RevocationsRead } from './revocation-reads'

const at = new Date('2026-08-01T12:00:00Z')
const entry = (id: number, userId: string, sessionId: string | null = null): Revocation => ({ id, userId, sessionId, revokedAt: at })

// A table of revocations the list reads, on a clock the test moves. `commit` adds entries as they commit, in id order
// as the table's lock keeps them; a read takes those after the id it asks for.
const setup = (entries: Revocation[] = [], userTrigger = true) => {
  const committed: Revocation[] = [...entries]
  const table = { userTrigger, commit: (...more: Revocation[]) => committed.push(...more) }
  let clock = at.getTime()
  const read = vi.fn(async (after: number): Promise<RevocationsRead> => ({ userTrigger: table.userTrigger, entries: committed.filter((revocation) => revocation.id > after) }))
  const report = vi.fn()
  const list = revocationList({ read, report, now: () => clock })
  return { table, read, report, list, tick: (ms: number) => (clock += ms) }
}

describe('revocationList', () => {
  it("sends to the store a token whose session or user has an entry past its rev, and only those", async () => {
    const { list } = setup([entry(3, 'ana', 's1'), entry(5, 'bob')])
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 2 })).toBe('untracked')
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 3 })).toBe('standing')
    // Signing out one session leaves the user's other sessions to the list.
    expect(await list.standing({ userId: 'ana', sessionId: 's2', rev: 0 })).toBe('standing')
    expect(await list.standing({ userId: 'bob', sessionId: 's9', rev: 4 })).toBe('untracked')
    expect(await list.standing({ userId: 'bob', rev: 4 })).toBe('untracked')
    expect(await list.standing({ userId: 'bob', rev: 5 })).toBe('standing')
  })

  it('reads an entry that commits long after the token was issued, from the latest id it read', async () => {
    const { table, read, list, tick } = setup([entry(9, 'bob')])
    // Entry 10 ends session s1 and stays open; a token for s1 is issued meanwhile, with rev 9.
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 9 })).toBe('standing')
    tick(10 * 60 * 1000)
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 9 })).toBe('standing')
    table.commit(entry(10, 'ana', 's1'))
    tick(2001)
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 9 })).toBe('untracked')
    expect(read.mock.calls).toEqual([[0], [9], [9]])
  })

  it('reads once before the first check, then again in the background after a second, after the latest id it read', async () => {
    const { table, read, list, tick } = setup([entry(1, 'ana')])
    await list.standing({ userId: 'ana', rev: 1 })
    await list.standing({ userId: 'ana', rev: 1 })
    expect(read.mock.calls).toEqual([[0]])
    table.commit(entry(2, 'ana'))
    tick(1001)
    // The check that starts the read answers from the copy it has; the next one sees the new entry.
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('standing')
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('untracked')
    expect(read.mock.calls).toEqual([[0], [1]])
  })

  it('waits for a read when its copy is older than two seconds, as after a quiet spell', async () => {
    const { table, read, list, tick } = setup()
    await list.standing({ userId: 'ana', rev: 0 })
    table.commit(entry(1, 'ana'))
    tick(2001)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('untracked')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('shares one read among checks at once', async () => {
    const { read, list } = setup()
    await Promise.all([list.standing({ userId: 'ana', rev: 0 }), list.standing({ userId: 'bob', rev: 0 })])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('answers untracked while the user table has no trigger that writes revocations', async () => {
    const { list } = setup([], false)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('untracked')
  })

  it('fails a check before its first read, and after one keeps its copy and reports a failed read', async () => {
    const { table, read, report, list, tick } = setup([entry(1, 'ana')])
    read.mockRejectedValueOnce(new Error('database down'))
    await expect(list.standing({ userId: 'ana', rev: 0 })).rejects.toThrow('database down')
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('untracked')
    table.commit(entry(2, 'bob'))
    read.mockRejectedValueOnce(new Error('database down'))
    tick(2001)
    expect(await list.standing({ userId: 'bob', rev: 0 })).toBe('standing')
    expect(report).toHaveBeenCalledWith(new Error('database down'))
  })

  it('forgets an entry once every token it could refuse has expired', async () => {
    const { list, tick } = setup([entry(1, 'ana')])
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('untracked')
    tick(revocationKeptSeconds * 1000 + 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
  })
})

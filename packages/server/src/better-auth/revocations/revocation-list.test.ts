import { describe, expect, it, vi } from 'vitest'
import { revocationList } from './revocation-list'
import { revocationKeptSeconds } from './revocation-names'
import type { Revocation, RevocationsRead } from './revocation-reads'

const at = new Date('2026-08-01T12:00:00Z')
const entry = (id: number, userId: string, sessionId: string | null = null, revokedAt = at): Revocation => ({ id, userId, sessionId, revokedAt })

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
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 2 })).toBe('revoked')
    expect(await list.standing({ userId: 'ana', sessionId: 's1', rev: 3 })).toBe('standing')
    // Signing out one session leaves the user's other sessions working.
    expect(await list.standing({ userId: 'ana', sessionId: 's2', rev: 0 })).toBe('standing')
    expect(await list.standing({ userId: 'bob', sessionId: 's9', rev: 4 })).toBe('revoked')
    expect(await list.standing({ userId: 'bob', rev: 4 })).toBe('revoked')
    expect(await list.standing({ userId: 'bob', rev: 5 })).toBe('standing')
  })

  it('reads once before the first check, then again in the background after a second, from the last id it read', async () => {
    const { table, read, list, tick } = setup([entry(1, 'ana')])
    await list.standing({ userId: 'ana', rev: 1 })
    await list.standing({ userId: 'ana', rev: 1 })
    expect(read.mock.calls).toEqual([[0]])
    table.entries.push(entry(2, 'ana'))
    tick(1001)
    // The check that starts the read answers from the copy it has; the next one sees the new entry.
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('standing')
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('revoked')
    expect(read.mock.calls).toEqual([[0], [1]])
  })

  it('waits for a read when its copy is older than two seconds, as after a quiet spell', async () => {
    const { table, read, list, tick } = setup()
    await list.standing({ userId: 'ana', rev: 0 })
    table.entries.push(entry(1, 'ana'))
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
    const { list } = setup([entry(1, 'ana')], false)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('untracked')
  })

  it('fails a check before its first read, and after one keeps its copy and reports a failed read', async () => {
    const { table, read, report, list, tick } = setup([entry(1, 'ana')])
    read.mockRejectedValueOnce(new Error('database down'))
    await expect(list.standing({ userId: 'ana', rev: 0 })).rejects.toThrow('database down')
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    table.entries.push(entry(2, 'bob'))
    read.mockRejectedValueOnce(new Error('database down'))
    tick(2001)
    expect(await list.standing({ userId: 'bob', rev: 0 })).toBe('standing')
    expect(report).toHaveBeenCalledWith(new Error('database down'))
  })

  it('forgets an entry once every token it refuses has expired', async () => {
    const { list, tick } = setup([entry(1, 'ana')])
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    tick(revocationKeptSeconds * 1000 + 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
  })
})

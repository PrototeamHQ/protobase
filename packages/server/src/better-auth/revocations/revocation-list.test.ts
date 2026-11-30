import { describe, expect, it, vi } from 'vitest'
import { revocationList } from './revocation-list'
import type { RevocationsRead } from './revocation-reads'

const at = new Date('2026-08-01T12:00:00Z')

type Entry = { userId: string; sessionId: string | null; rev: number }

// A table of revocations the list reads whole, grouped as the database groups it, on a clock the test moves. `commit`
// adds an entry at the user's revision; `deleteOrganization` one for an organization, deleted at that second; `clean`
// deletes the users' and sessions' entries, as the cleanup does.
const setup = (userTrigger = true) => {
  let entries: Entry[] = []
  const organizations: { key: string; deletedAt: number }[] = []
  let clock = at.getTime()
  const table = {
    userTrigger,
    commit: (userId: string, rev: number, sessionId: string | null = null) => entries.push({ userId, sessionId, rev }),
    deleteOrganization: (key: string, deletedAt: number) => organizations.push({ key, deletedAt }),
    clean: (keep: (entry: Entry) => boolean = () => false) => (entries = entries.filter(keep)),
  }
  const highest = (key: (entry: Entry) => string | null) => {
    const byKey = new Map<string, number>()
    for (const entry of entries) {
      const k = key(entry)
      if (k !== null) byKey.set(k, Math.max(byKey.get(k) ?? 0, entry.rev))
    }
    return [...byKey].map(([k, rev]) => ({ key: k, rev }))
  }
  const read = vi.fn(
    async (): Promise<RevocationsRead> => ({
      userTrigger: table.userTrigger,
      users: highest((entry) => (entry.sessionId === null ? entry.userId : null)),
      sessions: highest((entry) => entry.sessionId),
      organizations,
    }),
  )
  const report = vi.fn()
  const list = revocationList({ read, report, now: () => clock })
  return { table, read, report, list, tick: (ms: number) => (clock += ms) }
}

describe('revocationList', () => {
  it("refuses a token issued at a revision below its session's or its user's highest entry, and only those", async () => {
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

  it('reads an entry that commits after later ones were read, however long after', async () => {
    const { table, list, tick } = setup()
    table.commit('bob', 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
    tick(10 * 60 * 1000)
    table.commit('ana', 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
  })

  it('takes each read whole, so a read twice changes nothing and an entry the cleanup deleted leaves the copy', async () => {
    const { table, list, tick } = setup()
    table.commit('ana', 1)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    tick(2001)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    table.clean()
    tick(2001)
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
  })

  it('reads once before the first check, then again in the background after a second', async () => {
    const { table, read, list, tick } = setup()
    table.commit('ana', 1)
    await list.standing({ userId: 'ana', rev: 1 })
    await list.standing({ userId: 'ana', rev: 1 })
    expect(read).toHaveBeenCalledTimes(1)
    table.commit('ana', 2)
    tick(1001)
    // The check that starts the read answers from the copy it has; the next one sees the new entry.
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('standing')
    expect(await list.standing({ userId: 'ana', rev: 1 })).toBe('revoked')
    expect(read).toHaveBeenCalledTimes(2)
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
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('revoked')
    expect(report).toHaveBeenCalledWith(new Error('database down'))
  })

  it("refuses a token naming a deleted organization, and leaves another organization's and the holder's other tokens working", async () => {
    const { table, list } = setup()
    const deletedAt = at.getTime() / 1000
    table.deleteOrganization('acme', deletedAt)
    // Ana holds a global role and entered Acme without being a member: her token naming it ends, her others do not.
    expect(await list.standing({ userId: 'ana', rev: 0, organizationId: 'acme', issuedAt: deletedAt - 60 })).toBe('revoked')
    expect(await list.standing({ userId: 'ana', rev: 0, organizationId: 'globex', issuedAt: deletedAt - 60 })).toBe('standing')
    expect(await list.standing({ userId: 'ana', rev: 0 })).toBe('standing')
    expect(await list.standing({ userId: 'bob', rev: 0, organizationId: 'globex', issuedAt: deletedAt - 60 })).toBe('standing')
  })
})

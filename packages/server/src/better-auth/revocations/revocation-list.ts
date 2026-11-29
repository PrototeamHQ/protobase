import { revocationKeptSeconds } from './revocation-names'
import type { Revocation, RevocationsCursor, RevocationsRead } from './revocation-reads'

/** A token as the revocations see it: its user, its session (`sid`) and its `rev` claim, the user's revision then (`userRevision`). */
export type RevocableToken = { userId: string; sessionId?: string; rev: number }

/**
 * Whether a token stands against the revocations: `untracked` while the user table has no trigger that writes them,
 * so a role change or a ban would go unseen and the token must be checked in the store instead.
 */
export type RevocationStanding = 'standing' | 'revoked' | 'untracked'

export type RevocationListOptions = {
  /** Reads the entries since the read before, every one at first (`readRevocations`). */
  read: (cursor: RevocationsCursor) => Promise<RevocationsRead>
  /** Where a failed read in the background goes. */
  report: (error: unknown) => void
  now?: () => number
  /** A list older than this is read again in the background, while checks go on with it. Default 1 second. */
  refreshMs?: number
  /** A list older than this, as after a quiet spell, is read again before a check answers. Default 2 seconds. */
  staleMs?: number
}

/** The revocations of this instance: entries kept by user and by session, each its latest revision's, for `revocationKeptSeconds`. */
export type RevocationList = { standing: (token: RevocableToken) => Promise<RevocationStanding> }

/**
 * An in-memory copy of the token revocations, read again about every second while tokens are checked: a check reads
 * nothing itself, but waits for a read when the copy is older than `staleMs` or was never read. A failed read in the
 * background is reported and the copy is kept, so a revoked token works until the next read that succeeds, or until it
 * expires; a check that waits for a read that fails goes on with the copy it has, and fails only before the first read.
 */
export const revocationList = ({ read, report, now = Date.now, refreshMs = 1000, staleMs = 2000 }: RevocationListOptions): RevocationList => {
  const users = new Map<string, Revocation>()
  const sessions = new Map<string, Revocation>()
  let cursor: RevocationsCursor = { after: 0 }
  let userTrigger = false
  let readAt: number | undefined
  let reading: Promise<void> | undefined

  const keep = (byKey: Map<string, Revocation>, key: string, entry: Revocation) => {
    if ((byKey.get(key)?.rev ?? 0) < entry.rev) byKey.set(key, entry)
  }
  // The entries no token outlives go, as they go from the table.
  const prune = (byKey: Map<string, Revocation>, before: number) => {
    for (const [key, entry] of byKey) if (entry.revokedAt.getTime() < before) byKey.delete(key)
  }
  const apply = (result: RevocationsRead, at: number) => {
    for (const entry of result.entries) {
      if (entry.sessionId === null) keep(users, entry.userId, entry)
      else keep(sessions, entry.sessionId, entry)
    }
    cursor = { after: result.entries.reduce((highest, entry) => Math.max(highest, entry.id), cursor.after), at: result.at }
    userTrigger = result.userTrigger
    readAt = at
    const before = at - revocationKeptSeconds * 1000
    prune(users, before)
    prune(sessions, before)
  }
  // Concurrent checks share one read.
  const refresh = () => {
    const at = now()
    reading ??= read(cursor)
      .then((result) => apply(result, at))
      .finally(() => {
        reading = undefined
      })
    return reading
  }

  return {
    standing: async ({ userId, sessionId, rev }) => {
      const age = readAt === undefined ? Infinity : now() - readAt
      if (age > staleMs) await refresh().catch((error: unknown) => (readAt === undefined ? Promise.reject(error) : report(error)))
      else if (age > refreshMs) refresh().catch(report)
      if (!userTrigger) return 'untracked'
      const latest = Math.max(users.get(userId)?.rev ?? 0, sessionId === undefined ? 0 : (sessions.get(sessionId)?.rev ?? 0))
      return latest > rev ? 'revoked' : 'standing'
    },
  }
}

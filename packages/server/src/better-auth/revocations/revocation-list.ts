import { clockMarginSeconds, revocationKeptSeconds } from './revocation-names'
import { lateCommitSeconds, type Revocation, type RevocationsRead } from './revocation-reads'

/** A token as the revocations see it: its user, its session (`sid`), its `rev` claim and when it was issued (`iat`, in seconds). */
export type RevocableToken = { userId: string; sessionId?: string; rev: number; issuedAt: number }

/**
 * Whether a token stands against the revocations: `untracked` while the user table has no trigger that writes them,
 * so a role change or a ban would go unseen, or while an entry its `rev` counts may have committed after its issue read
 * the session and the user; the token must then be checked in the store instead.
 */
export type RevocationStanding = 'standing' | 'revoked' | 'untracked'

export type RevocationListOptions = {
  /** Reads the entries after an id, 0 for every one (`readRevocations`). */
  read: (after: number) => Promise<RevocationsRead>
  /** Where a failed read in the background goes. */
  report: (error: unknown) => void
  now?: () => number
  /** A list older than this is read again in the background, while checks go on with it. Default 1 second. */
  refreshMs?: number
  /** A list older than this, as after a quiet spell, is read again before a check answers. Default 2 seconds. */
  staleMs?: number
}

/** The revocations of this instance: entries kept by user and by session, each its latest id, for `revocationKeptSeconds`. */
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
  let after = 0
  let userTrigger = false
  let readAt: number | undefined
  let reading: Promise<void> | undefined

  const keep = (byKey: Map<string, Revocation>, key: string, entry: Revocation) => {
    if ((byKey.get(key)?.id ?? 0) < entry.id) byKey.set(key, entry)
  }
  // The entries no token outlives go, as they go from the table.
  const prune = (byKey: Map<string, Revocation>, before: number) => {
    for (const [key, entry] of byKey) if (entry.revokedAt.getTime() < before) byKey.delete(key)
  }
  const apply = (result: RevocationsRead, at: number) => {
    for (const entry of result.entries) {
      if (entry.sessionId === null) keep(users, entry.userId, entry)
      else keep(sessions, entry.sessionId, entry)
      after = Math.max(after, entry.id)
    }
    userTrigger = result.userTrigger
    readAt = at
    const before = at - revocationKeptSeconds * 1000
    prune(users, before)
    prune(sessions, before)
  }
  // Concurrent checks share one read.
  const refresh = () => {
    const at = now()
    reading ??= read(after)
      .then((result) => apply(result, at))
      .finally(() => {
        reading = undefined
      })
    return reading
  }

  return {
    standing: async ({ userId, sessionId, rev, issuedAt }) => {
      const age = readAt === undefined ? Infinity : now() - readAt
      if (age > staleMs) await refresh().catch((error: unknown) => (readAt === undefined ? Promise.reject(error) : report(error)))
      else if (age > refreshMs) refresh().catch(report)
      if (!userTrigger) return 'untracked'
      const entries = [users.get(userId), sessionId === undefined ? undefined : sessions.get(sessionId)].filter((entry) => entry !== undefined)
      if (entries.some((entry) => entry.id > rev)) return 'revoked'
      // An entry `rev` counts that was written shortly before the token may have committed after the issue read the
      // session and the user, or after a later entry gave the token its `rev`, as ids are taken before commit.
      const settled = (issuedAt - lateCommitSeconds - clockMarginSeconds) * 1000
      return entries.some((entry) => entry.revokedAt.getTime() > settled) ? 'untracked' : 'standing'
    },
  }
}

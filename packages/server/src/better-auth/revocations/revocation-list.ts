import { organizationRevoked } from './organization-revocations'
import type { RevocationsRead, RevokedAt } from './revocation-reads'

/**
 * A token as the revocations see it: its user, its session (`sid`), its `rev` claim, the user's revision then
 * (`userRevision`), and its organization (`org`) with when it was issued (`iat`).
 */
export type RevocableToken = { userId: string; sessionId?: string; rev: number; organizationId?: string; issuedAt?: number }

/**
 * Whether a token stands against the revocations: `untracked` while the user table has no trigger that writes them,
 * so a role change or a ban would go unseen and the token must be checked in the store instead.
 */
export type RevocationStanding = 'standing' | 'revoked' | 'untracked'

export type RevocationListOptions = {
  /**
   * Reads the highest revision of every user and session the table keeps, or given the snapshot of an earlier read,
   * those of the entries committed since (`readRevocations`).
   */
  read: (since?: string) => Promise<RevocationsRead>
  /** Where a failed read in the background goes. */
  report: (error: unknown) => void
  now?: () => number
  /** A list older than this is read again in the background, while checks go on with it. Default 1 second. */
  refreshMs?: number
  /** A list older than this, as after a quiet spell, is read again before a check answers. Default 2 seconds. */
  staleMs?: number
  /** A list whose last whole read is older than this reads the whole table again, which drops what the cleanup deleted. Default 5 minutes. */
  wholeMs?: number
}

/**
 * The revocations of this instance: the highest revision of each user's entries and of each session's, and when each
 * deleted organization went, as last read.
 */
export type RevocationList = { standing: (token: RevocableToken) => Promise<RevocationStanding> }

/**
 * An in-memory copy of the token revocations, read again about every second while tokens are checked: a check reads
 * nothing itself, but waits for a read when the copy is older than `staleMs` or was never read. A read takes only the
 * entries committed since the one before and adds them to the copy; every `wholeMs` one reads the whole table and
 * replaces it, dropping the entries the cleanup deleted, which refuse only tokens that expired. A failed read in the
 * background is reported and the copy is kept, so a revoked token works until the next read that succeeds, which takes
 * what the failed one missed, or until it expires; a check that waits for a read that fails goes on with the copy it
 * has, and fails only before the first read.
 */
export const revocationList = ({ read, report, now = Date.now, refreshMs = 1000, staleMs = 2000, wholeMs = 5 * 60 * 1000 }: RevocationListOptions): RevocationList => {
  let users = new Map<string, number>()
  let sessions = new Map<string, number>()
  let organizations = new Map<string, number>()
  let userTrigger = false
  let snapshot: string | undefined
  let wholeAt: number | undefined
  let readAt: number | undefined
  let reading: Promise<void> | undefined

  // A whole read replaces the copy; a read of the newer entries raises each key to the higher of the two, so reading
  // the same entries twice changes nothing.
  const merged = <T extends { key: string }>(into: Map<string, number>, list: T[], value: (entry: T) => number, whole: boolean) => {
    const map = whole ? new Map<string, number>() : into
    for (const entry of list) map.set(entry.key, Math.max(map.get(entry.key) ?? 0, value(entry)))
    return map
  }
  const apply = (result: RevocationsRead, at: number) => {
    users = merged(users, result.users, ({ rev }) => rev, result.whole)
    sessions = merged(sessions, result.sessions, ({ rev }) => rev, result.whole)
    organizations = merged(organizations, result.organizations, ({ deletedAt }) => deletedAt, result.whole)
    userTrigger = result.userTrigger
    snapshot = result.snapshot
    if (result.whole) wholeAt = at
    readAt = at
  }
  // Concurrent checks share one read.
  const refresh = () => {
    const at = now()
    const since = wholeAt !== undefined && at - wholeAt <= wholeMs ? snapshot : undefined
    reading ??= read(since)
      .then((result) => apply(result, at))
      .finally(() => {
        reading = undefined
      })
    return reading
  }

  return {
    standing: async ({ userId, sessionId, rev, organizationId, issuedAt }) => {
      const age = readAt === undefined ? Infinity : now() - readAt
      if (age > staleMs) await refresh().catch((error: unknown) => (readAt === undefined ? Promise.reject(error) : report(error)))
      else if (age > refreshMs) refresh().catch(report)
      if (!userTrigger) return 'untracked'
      const latest = Math.max(users.get(userId) ?? 0, sessionId === undefined ? 0 : (sessions.get(sessionId) ?? 0))
      return latest > rev || organizationRevoked(organizations, organizationId, issuedAt) ? 'revoked' : 'standing'
    },
  }
}

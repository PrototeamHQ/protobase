import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { singleUseTable } from './limits-sql'

/**
 * Keys that work once each, on one database: `keep` files a value under a key until `expiresAt`, which `take` gives
 * back once, before then, and never again; `claim` answers `true` for the first claim of a key before it expires, such
 * as a nonce or a proof's id, and `false` for every later one.
 */
export type SingleUse = {
  keep: (key: string, value: unknown, expiresAt: number) => Promise<void>
  take: (key: string) => Promise<unknown>
  claim: (key: string, expiresAt: number) => Promise<boolean>
}

// How often a process deletes the expired keys, at the first keep or claim after it.
const pruneEveryMs = 60_000

// How long a key's row outlives its expiry before it is deleted. A claim is refused while the row is there, so a claim
// that passed its caller's expiry check just before the expiry, then stalled, still meets the row; and another process's
// clock that runs ahead by less than this deletes nothing a claim could still meet.
const keptPastExpiryMs = 600_000

// The key as the table keeps it: a fixed 32 bytes, whatever the caller's key holds, such as a token.
const storedKey = (key: string) => createHash('sha256').update(key).digest()

/**
 * The single-use keys every process serving the app shares, in the `limits` schema's single-use table: one statement
 * each, so of two processes taking or claiming one key at once only one gets it. Time is this process's clock (`now`).
 * Each database the returned function gets shares this process's pruning, which deletes, once a minute, the keys that
 * expired more than 10 minutes before.
 */
export const createSingleUse = ({ now = () => Date.now() }: { now?: () => number } = {}) => {
  let prunedAt = -Infinity

  const prune = async (db: Db, at: number) => {
    if (at - prunedAt < pruneEveryMs) return
    prunedAt = at
    await sql`delete from ${sql.raw(singleUseTable)} where "expires_at" <= ${new Date(at - keptPastExpiryMs)}`.execute(db)
  }

  return (db: Db): SingleUse => ({
    keep: async (key, value, expiresAt) => {
      await prune(db, now())
      await sql`insert into ${sql.raw(singleUseTable)} ("key", "value", "expires_at") values (${storedKey(key)}, ${JSON.stringify(value)}::jsonb, ${new Date(expiresAt)})`.execute(db)
    },
    take: async (key) => {
      const { rows } = await sql<{ value: unknown; expires_at: Date }>`delete from ${sql.raw(singleUseTable)} where "key" = ${storedKey(key)} returning "value", "expires_at"`.execute(db)
      const row = rows[0]
      if (!row || row.expires_at.getTime() <= now()) return
      return row.value
    },
    claim: async (key, expiresAt) => {
      await prune(db, now())
      // A key whose row expired is claimed anew, by this process's clock; its caller refuses an expired key before.
      const at = now()
      if (expiresAt <= at) return false
      const { rows } = await sql`insert into ${sql.raw(singleUseTable)} as u ("key", "expires_at") values (${storedKey(key)}, ${new Date(expiresAt)})
        on conflict ("key") do update set "value" = null, "expires_at" = excluded."expires_at" where u."expires_at" <= ${new Date(at)}
        returning 1 as "claimed"`.execute(db)
      return rows.length > 0
    },
  })
}

export type SingleUseStore = ReturnType<typeof createSingleUse>

import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { takesTable } from './limits-sql'

/** At most `max` takes of a key in a window of `window` seconds, which opens at the key's first take. */
export type LimitRule = { window: number; max: number }

// How often a process deletes the windows that ended, at the first take after it.
const pruneEveryMs = 60_000

// The key as the table keeps it: a fixed 32 bytes, whatever the caller's key holds, such as a client's address.
const storedKey = (key: string) => createHash('sha256').update(key).digest()

// Whole seconds until `expiresAt`, at least one.
const secondsUntil = (expiresAt: Date, at: number) => Math.max(1, Math.ceil((expiresAt.getTime() - at) / 1000))

/**
 * The rate limits every process serving the app shares, counted in the `limits` schema's takes table. `take` counts one
 * take of `key` in one statement, an upsert that locks the key's row, so takes sent at once, to any process, never pass
 * the limit together: it answers `0` when the take fits, else the seconds until the window lets one through again. A
 * refused take is counted too, without moving the window's end. `spent` answers the same without taking. Time is this
 * process's clock (`now`). The statements run on the database `open` gives at the first take, never in a request's
 * transaction, so a request that rolls back keeps its take, and a failing database fails the request rather than
 * letting it through. Once a minute a take first deletes the windows that ended.
 */
export const createLimiter = (open: () => Db, { now = () => Date.now() }: { now?: () => number } = {}) => {
  let prunedAt = -Infinity
  let opened: Db | undefined
  const db = () => (opened ??= open())

  const prune = async (at: number) => {
    if (at - prunedAt < pruneEveryMs) return
    prunedAt = at
    await sql`delete from ${sql.raw(takesTable)} where "expires_at" <= ${new Date(at)}`.execute(db())
  }

  const take = async (key: string, { window, max }: LimitRule) => {
    const at = now()
    await prune(at)
    const current = new Date(at)
    const { rows } = await sql<{ count: number; expires_at: Date }>`insert into ${sql.raw(takesTable)} as t ("key", "count", "expires_at") values (${storedKey(key)}, 1, ${new Date(at + window * 1000)})
      on conflict ("key") do update set
        "count" = case when t."expires_at" <= ${current} then 1 else t."count" + 1 end,
        "expires_at" = case when t."expires_at" <= ${current} then excluded."expires_at" else t."expires_at" end
      returning "count", "expires_at"`.execute(db())
    const row = rows[0]!
    return row.count <= max ? 0 : secondsUntil(row.expires_at, at)
  }

  const spent = async (key: string, { max }: LimitRule) => {
    const at = now()
    const { rows } = await sql<{ count: number; expires_at: Date }>`select "count", "expires_at" from ${sql.raw(takesTable)} where "key" = ${storedKey(key)} and "expires_at" > ${new Date(at)}`.execute(db())
    const row = rows[0]
    return row && row.count >= max ? secondsUntil(row.expires_at, at) : 0
  }

  return { take, spent }
}

export type Limiter = ReturnType<typeof createLimiter>

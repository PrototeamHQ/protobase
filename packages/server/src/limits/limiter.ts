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
const secondsUntil = (expiresAt: number, at: number) => Math.max(1, Math.ceil((expiresAt - at) / 1000))

// A key under one rule: takes of it count together in one upsert, and its refusal stands for that rule alone.
const ruled = (key: string, { window, max }: LimitRule) => `${window}|${max}|${key}`

// A take waiting for its key's next upsert.
type Waiter = { resolve: (wait: number) => void; reject: (error: unknown) => void }

/**
 * The rate limits every process serving the app shares, counted in the `limits` schema's takes table. `take` counts
 * takes of `key` in an upsert that locks the key's row, so takes sent at once, to any process, never pass the limit
 * together: it answers `0` when the take fits, else the seconds until the window lets one through again. A burst of
 * takes of one key in this process waits on no row lock: the first runs its upsert at once, and those that arrive while
 * it runs count together in the next, which adds all of them and gives each the count it would have had alone. Once a
 * key's window refused a take, this process refuses its takes until that window ends without asking the database,
 * which would refuse them too, as a refused take never moves the window's end. `spent` answers whether a key spent its
 * takes without taking one. Time is this process's clock (`now`). The statements run on the database `open` gives at
 * the first take, never in a request's transaction, so a request that rolls back keeps its take, and a failing database
 * fails the request rather than letting it through. Once a minute a take first deletes the windows that ended.
 */
export const createLimiter = (open: () => Db, { now = () => Date.now() }: { now?: () => number } = {}) => {
  let prunedAt = -Infinity
  let opened: Db | undefined
  const db = () => (opened ??= open())
  // The keys whose upsert runs, with the takes that wait for the next one.
  const queued = new Map<string, Waiter[]>()
  // The keys this process saw refused, with when their window ends.
  const refused = new Map<string, number>()

  const prune = async (at: number) => {
    if (at - prunedAt < pruneEveryMs) return
    prunedAt = at
    for (const [key, endsAt] of refused) if (endsAt <= at) refused.delete(key)
    await sql`delete from ${sql.raw(takesTable)} where "expires_at" <= ${new Date(at)}`.execute(db())
  }

  // Counts `takes` takes of `key` in one upsert: the window's count with them all, and when it ends.
  const upsert = async (key: string, takes: number, { window }: LimitRule) => {
    const at = now()
    await prune(at)
    const current = new Date(at)
    const { rows } = await sql<{ count: number; expires_at: Date }>`insert into ${sql.raw(takesTable)} as t ("key", "count", "expires_at") values (${storedKey(key)}, ${takes}, ${new Date(at + window * 1000)})
      on conflict ("key") do update set
        "count" = case when t."expires_at" <= ${current} then excluded."count" else t."count" + excluded."count" end,
        "expires_at" = case when t."expires_at" <= ${current} then excluded."expires_at" else t."expires_at" end
      returning "count", "expires_at"`.execute(db())
    const row = rows[0]!
    return { at, count: row.count, endsAt: row.expires_at.getTime() }
  }

  // Runs the upserts of `key` until no take waits: each counts the takes that arrived while the one before ran.
  const drain = async (key: string, rule: LimitRule, first: Waiter[]) => {
    const name = ruled(key, rule)
    let waiters = first
    while (waiters.length > 0) {
      queued.set(name, [])
      const counted = await upsert(key, waiters.length, rule).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      )
      if ('error' in counted) for (const waiter of waiters) waiter.reject(counted.error)
      else {
        const { at, count, endsAt } = counted.result
        if (count > rule.max) refused.set(name, endsAt)
        // The window's count before these takes, then each take in turn.
        const before = count - waiters.length
        waiters.forEach((waiter, index) => waiter.resolve(before + index + 1 <= rule.max ? 0 : secondsUntil(endsAt, at)))
      }
      waiters = queued.get(name)!
    }
    queued.delete(name)
  }

  // The seconds until the window of a key this process saw refused ends, or `undefined` once it ended.
  const refusedFor = (name: string, at: number) => {
    const endsAt = refused.get(name)
    if (endsAt === undefined) return
    if (endsAt > at) return secondsUntil(endsAt, at)
    refused.delete(name)
  }

  const take = (key: string, rule: LimitRule) => {
    const name = ruled(key, rule)
    const wait = refusedFor(name, now())
    if (wait !== undefined) return Promise.resolve(wait)
    return new Promise<number>((resolve, reject) => {
      const waiting = queued.get(name)
      if (waiting) return void waiting.push({ resolve, reject })
      void drain(key, rule, [{ resolve, reject }])
    })
  }

  const spent = async (key: string, rule: LimitRule) => {
    const at = now()
    const wait = refusedFor(ruled(key, rule), at)
    if (wait !== undefined) return wait
    const { rows } = await sql<{ count: number; expires_at: Date }>`select "count", "expires_at" from ${sql.raw(takesTable)} where "key" = ${storedKey(key)} and "expires_at" > ${new Date(at)}`.execute(db())
    const row = rows[0]
    return row && row.count >= rule.max ? secondsUntil(row.expires_at.getTime(), at) : 0
  }

  return { take, spent }
}

export type Limiter = ReturnType<typeof createLimiter>

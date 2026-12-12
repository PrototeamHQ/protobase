import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { recordedDb } from '../workflows/triggers/recorded-db'
import { createLimiter } from './limiter'

const at = Date.UTC(2026, 7, 1)
const hashed = (key: string) => createHash('sha256').update(key).digest()

// A limiter over a recorded database whose upsert answers `count` and a window ending `left` seconds from now.
const limiterAt = (count: number, left = 60, now = () => at) => {
  const recorded = recordedDb((statement) => (statement.sql.startsWith('insert') || statement.sql.startsWith('select') ? [{ count, expires_at: new Date(at + left * 1000) }] : []))
  return { limiter: createLimiter(() => recorded.db, { now }), statements: recorded.statements }
}

describe('createLimiter', () => {
  it("takes in one upsert of the key's SHA-256, opening a window of the rule's seconds or counting in the one that runs", async () => {
    const { limiter, statements } = limiterAt(1)
    expect(await limiter.take('forms|contact|203.0.113.7', { window: 60, max: 5 })).toBe(0)
    const upsert = statements.find((statement) => statement.sql.startsWith('insert'))!
    expect(upsert.sql).toBe(
      'insert into "limits"."takes" as t ("key", "count", "expires_at") values ($1, $2, $3) on conflict ("key") do update set "count" = case when t."expires_at" <= $4 then excluded."count" else t."count" + excluded."count" end, "expires_at" = case when t."expires_at" <= $5 then excluded."expires_at" else t."expires_at" end returning "count", "expires_at"',
    )
    expect(upsert.parameters).toEqual([hashed('forms|contact|203.0.113.7'), 1, new Date(at + 60_000), new Date(at), new Date(at)])
  })

  it('counts the takes of a key that arrive while its upsert runs together in the next, each answered as if alone', async () => {
    let count = 0
    const recorded = recordedDb((statement) => {
      if (!statement.sql.startsWith('insert')) return []
      count += statement.parameters[1] as number
      return [{ count, expires_at: new Date(at + 60_000) }]
    })
    const limiter = createLimiter(() => recorded.db, { now: () => at })
    const waits = await Promise.all(Array.from({ length: 8 }, () => limiter.take('auth|203.0.113.7', { window: 60, max: 5 })))
    expect(waits).toEqual([0, 0, 0, 0, 0, 60, 60, 60])
    const upserts = recorded.statements.filter((statement) => statement.sql.startsWith('insert'))
    expect(upserts.map((statement) => statement.parameters[1])).toEqual([1, 7])
  })

  it('refuses the takes of a key refused in this process until its window ends without asking the database, under that rule alone', async () => {
    let now = at
    const { limiter, statements } = limiterAt(6, 30, () => now)
    expect(await limiter.take('k', { window: 60, max: 5 })).toBe(30)
    const asked = statements.length
    now += 10_000
    expect(await limiter.take('k', { window: 60, max: 5 })).toBe(20)
    expect(await limiter.spent('k', { window: 60, max: 5 })).toBe(20)
    expect(statements).toHaveLength(asked)
    await limiter.take('k', { window: 60, max: 10 })
    expect(statements).toHaveLength(asked + 1)
    now += 20_000
    await limiter.take('k', { window: 60, max: 5 })
    expect(statements).toHaveLength(asked + 2)
  })

  it('fails every take that waited for an upsert the database failed, and runs the next one again', async () => {
    let fail = true
    const recorded = recordedDb((statement) => {
      if (statement.sql.startsWith('insert') && fail) throw new Error('database down')
      return statement.sql.startsWith('insert') ? [{ count: 1, expires_at: new Date(at + 60_000) }] : []
    })
    const limiter = createLimiter(() => recorded.db, { now: () => at })
    const takes = [limiter.take('k', { window: 60, max: 5 }), limiter.take('k', { window: 60, max: 5 })]
    await expect(Promise.all(takes)).rejects.toThrow('database down')
    await expect(takes[1]).rejects.toThrow('database down')
    fail = false
    expect(await limiter.take('k', { window: 60, max: 5 })).toBe(0)
  })

  it('lets a take through up to the max, and refuses one past it with the whole seconds until its window ends', async () => {
    expect(await limiterAt(5).limiter.take('k', { window: 60, max: 5 })).toBe(0)
    expect(await limiterAt(6, 42.3).limiter.take('k', { window: 60, max: 5 })).toBe(43)
    expect(await limiterAt(6, 0.2).limiter.take('k', { window: 60, max: 5 })).toBe(1)
  })

  it('tells whether a key spent its takes without taking one', async () => {
    const spent = limiterAt(5, 30)
    expect(await spent.limiter.spent('k', { window: 60, max: 5 })).toBe(30)
    expect(spent.statements.map((statement) => statement.sql)).toEqual(['select "count", "expires_at" from "limits"."takes" where "key" = $1 and "expires_at" > $2'])
    expect(await limiterAt(4, 30).limiter.spent('k', { window: 60, max: 5 })).toBe(0)
    const none = recordedDb()
    expect(await createLimiter(() => none.db).spent('k', { window: 60, max: 5 })).toBe(0)
  })

  it('deletes the windows that ended at its first take and then once a minute, not at every take', async () => {
    let now = at
    const { limiter, statements } = limiterAt(1, 60, () => now)
    await limiter.take('a', { window: 60, max: 5 })
    now += 59_000
    await limiter.take('b', { window: 60, max: 5 })
    now += 1_000
    await limiter.take('c', { window: 60, max: 5 })
    const deletes = statements.filter((statement) => statement.sql.startsWith('delete'))
    expect(deletes).toEqual([
      { sql: 'delete from "limits"."takes" where "expires_at" <= $1', parameters: [new Date(at)] },
      { sql: 'delete from "limits"."takes" where "expires_at" <= $1', parameters: [new Date(at + 60_000)] },
    ])
  })

  it('opens its database at the first take, and fails the take when the database does', async () => {
    let opened = 0
    const failing = createLimiter(() => {
      opened += 1
      throw new Error('no database')
    })
    expect(opened).toBe(0)
    await expect(failing.take('k', { window: 60, max: 5 })).rejects.toThrow('no database')
  })
})

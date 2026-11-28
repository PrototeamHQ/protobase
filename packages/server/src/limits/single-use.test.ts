import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { recordedDb } from '../workflows/triggers/recorded-db'
import { createSingleUse } from './single-use'

const at = Date.UTC(2026, 7, 1)
const hashed = (key: string) => createHash('sha256').update(key).digest()

describe('createSingleUse', () => {
  it("keeps a value under the key's SHA-256 until it expires", async () => {
    const { db, statements } = recordedDb()
    await createSingleUse({ now: () => at })(db).keep('bridge|t', { port: 22 }, at + 30_000)
    expect(statements.at(-1)).toEqual({
      sql: 'insert into "limits"."single_use" ("key", "value", "expires_at") values ($1, $2::jsonb, $3)',
      parameters: [hashed('bridge|t'), '{"port":22}', new Date(at + 30_000)],
    })
  })

  it('takes a kept value back in one delete, and none once it expired', async () => {
    const left = (ms: number) => recordedDb(() => [{ value: { port: 22 }, expires_at: new Date(at + ms) }])
    const running = left(1)
    expect(await createSingleUse({ now: () => at })(running.db).take('bridge|t')).toEqual({ port: 22 })
    expect(running.statements).toEqual([{ sql: 'delete from "limits"."single_use" where "key" = $1 returning "value", "expires_at"', parameters: [hashed('bridge|t')] }])
    expect(await createSingleUse({ now: () => at })(left(0).db).take('bridge|t')).toBeUndefined()
    expect(await createSingleUse({ now: () => at })(recordedDb().db).take('bridge|t')).toBeUndefined()
  })

  it('claims a key in one upsert that only an expired row lets through again', async () => {
    const first = recordedDb((statement) => (statement.sql.startsWith('insert') ? [{ claimed: 1 }] : []))
    expect(await createSingleUse({ now: () => at })(first.db).claim('dpop|j', at + 60_000)).toBe(true)
    expect(first.statements.at(-1)).toEqual({
      sql: 'insert into "limits"."single_use" as u ("key", "expires_at") values ($1, $2) on conflict ("key") do update set "value" = null, "expires_at" = excluded."expires_at" where u."expires_at" <= $3 returning 1 as "claimed"',
      parameters: [hashed('dpop|j'), new Date(at + 60_000), new Date(at)],
    })
    expect(await createSingleUse({ now: () => at })(recordedDb().db).claim('dpop|j', at + 60_000)).toBe(false)
    const expired = recordedDb(() => [{ claimed: 1 }])
    expect(await createSingleUse({ now: () => at })(expired.db).claim('dpop|j', at)).toBe(false)
    expect(expired.statements.filter((statement) => statement.sql.startsWith('insert'))).toEqual([])
  })

  it('deletes the keys expired 10 minutes before, at its first write and then once a minute, on whichever database it writes', async () => {
    let now = at
    const store = createSingleUse({ now: () => now })
    const [a, b] = [recordedDb(), recordedDb()]
    await store(a.db).claim('a', now + 1000)
    now += 59_000
    await store(b.db).keep('b', 1, now + 1000)
    now += 1_000
    await store(b.db).claim('c', now + 1000)
    const deletes = [...a.statements, ...b.statements].filter((statement) => statement.sql.startsWith('delete'))
    expect(deletes).toEqual([
      { sql: 'delete from "limits"."single_use" where "expires_at" <= $1', parameters: [new Date(at - 600_000)] },
      { sql: 'delete from "limits"."single_use" where "expires_at" <= $1', parameters: [new Date(at + 60_000 - 600_000)] },
    ])
  })
})

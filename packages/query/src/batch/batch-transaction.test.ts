import { EventEmitter } from 'node:events'
import { Kysely, PostgresDialect, sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { interactiveRefusal } from './batch-db'
import { batchEachQuery, batchTransaction } from './batch-transaction'

// Kysely's Postgres driver over one pg client that records what it is sent and answers each statement with its text.
const recordingDb = () => {
  const sent: string[] = []
  const client = Object.assign(new EventEmitter(), {
    query: vi.fn(async (text: string) => {
      sent.push(text)
      return { rows: [{ text }], command: 'SELECT', rowCount: 1 }
    }),
    release: vi.fn(),
  })
  const db = new Kysely<any>({ dialect: new PostgresDialect({ pool: { options: {}, connect: async () => client as any, end: async () => {} } }) })
  return { db, sent, client }
}

describe('batchTransaction', () => {
  it('sends the builders as one transaction and gives each its own result', async () => {
    const { db, sent, client } = recordingDb()
    const [first, second] = await batchTransaction(db, [db.selectFrom('a').select('x'), db.deleteFrom('b')], { readOnly: false })
    expect(sent).toEqual(['begin', 'select "x" from "a"', 'delete from "b"', 'commit'])
    expect(first.rows).toEqual([{ text: 'select "x" from "a"' }])
    expect(second.rows).toEqual([{ text: 'delete from "b"' }])
    expect(client.release).toHaveBeenCalledTimes(1)
  })

  it('builds the queries a callback returns from a database that only builds them', async () => {
    const { db, sent } = recordingDb()
    await batchTransaction(db, (q) => [q.updateTable('a').set({ x: 1 })], { readOnly: false })
    expect(sent).toEqual(['begin', 'update "a" set "x" = $1', 'commit'])
  })

  // Its type refuses an async callback already; these are the refusals of code that gets past it.
  it('refuses an interactive transaction: a callback that awaits a query', async () => {
    const { db, sent } = recordingDb()
    const interactive = async (q: Kysely<any>) => {
      await q.selectFrom('a').selectAll().execute()
      return [q.deleteFrom('a')]
    }
    await expect(batchTransaction(db, interactive as never, { readOnly: false })).rejects.toThrow(interactiveRefusal)
    expect(sent).toEqual([])
  })

  it('refuses an async callback that awaited nothing of the database', async () => {
    const { db } = recordingDb()
    await expect(batchTransaction(db, (async (q: Kysely<any>) => [q.deleteFrom('a')]) as never, { readOnly: false })).rejects.toThrow(interactiveRefusal)
  })

  it('refuses a query executed rather than built, and a transaction opened inside the callback', async () => {
    const { db, sent } = recordingDb()
    await expect(batchTransaction(db, (q) => [q.selectFrom('a').selectAll().execute()] as never, { readOnly: false })).rejects.toThrow(interactiveRefusal)
    await expect(batchTransaction(db, (q) => [q.transaction() as never], { readOnly: false })).rejects.toThrow(interactiveRefusal)
    expect(sent).toEqual([])
  })

  it('refuses a transaction for its database: it opens its own', async () => {
    const { db } = recordingDb()
    await expect(db.transaction().execute((trx) => batchTransaction(trx, [trx.deleteFrom('a')], { readOnly: false }))).rejects.toThrow('A batch opens its own transaction')
  })
})

describe('batchEachQuery', () => {
  it('sends each query as its own transaction with the settings, on one connection', async () => {
    const { db, sent, client } = recordingDb()
    const rows = await batchEachQuery(db, { readOnly: true, timeoutMs: 100 }, async (each) => {
      const { rows } = await sql`select 1`.execute(each)
      await each.selectFrom('a').select('x').execute()
      return rows
    })
    expect(rows).toEqual([{ text: 'select 1' }])
    const framed = (query: string) => ['start transaction read only', 'select set_config($1, $2, true)', query, 'commit']
    expect(sent).toEqual([...framed('select 1'), ...framed('select "x" from "a"')])
    expect(client.release).toHaveBeenCalledTimes(1)
  })

  it('sends queries made at once without waiting, each batch whole', async () => {
    const { db, sent } = recordingDb()
    await batchEachQuery(db, { readOnly: true }, (each) => Promise.all([sql`select 1`.execute(each), sql`select 2`.execute(each)]))
    expect(sent).toEqual(['start transaction read only', 'select 1', 'commit', 'start transaction read only', 'select 2', 'commit'])
  })

  it('refuses a transaction opened on it', async () => {
    const { db } = recordingDb()
    await expect(batchEachQuery(db, { readOnly: true }, async (each) => each.transaction())).rejects.toThrow(interactiveRefusal)
  })

  it('keeps the databases it derives each-query batches, which refuse a batch of their own', async () => {
    const { db, sent } = recordingDb()
    await batchEachQuery(db, { readOnly: false }, async (each) => {
      await each.withSchema('app').selectFrom('a').select('x').execute()
      for (const derived of [each.withSchema('app'), each.withPlugin({ transformQuery: ({ node }) => node, transformResult: async ({ result }) => result }), each.withoutPlugins(), each.withTables()]) {
        await expect(batchTransaction(derived, [derived.deleteFrom('a')], { readOnly: false })).rejects.toThrow('A batch opens its own transaction')
        expect(() => derived.transaction()).toThrow(interactiveRefusal)
      }
    })
    expect(sent).toEqual(['begin', 'select "x" from "app"."a"', 'commit'])
  })
})

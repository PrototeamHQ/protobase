import { randomBytes } from 'node:crypto'
import { Kysely, sql } from 'kysely'
import postgres from 'postgres'
import { afterAll, describe, expect, it } from 'vitest'
import { readOutbox, readOutboxBatch } from '../../packages/server/src/changes/outbox'
import { connectServer, databaseUrl, serverReachable } from '../../scripts/test-db/templates'
import { PostgresJsDialect } from '../examples/erp/kysely-postgres-js'
import { captureScenarios, dispatchJobs, raised, type TestDatabase } from './capture-scenarios'

const reachable = await serverReachable()
const id = randomBytes(4).toString('hex')
const created: string[] = []

// A database of its own on the test server, dropped after the file.
const freshDatabase = async (url = databaseUrl(`changes_${id}`)): Promise<TestDatabase> => {
  const name = new URL(url).pathname.slice(1)
  if (!created.includes(name)) {
    const server = connectServer()
    await server.unsafe(`create database "${name}"`)
    await server.end()
    created.push(name)
  }
  const client = postgres(url, { max: 2, onnotice: () => {} })
  return { db: new Kysely<any>({ dialect: new PostgresJsDialect(client) }), exec: async (text) => void (await client.unsafe(text)), close: () => client.end() }
}

afterAll(async () => {
  if (!reachable) return
  const server = connectServer()
  for (const name of created) await server.unsafe(`drop database if exists "${name}" with (force)`)
  await server.unsafe(`drop role if exists "outsider_${id}"`)
  await server.end()
})

describe.skipIf(!reachable)('change capture on Postgres', () => {
  captureScenarios(() => freshDatabase())

  it('dispatches 9 before 10, both when selecting a batch and when fetching its rows', async () => {
    const owner = await freshDatabase()
    try {
      await owner.exec(`truncate changes.outbox;
        alter table changes.outbox alter column id restart with 9;
        insert into sales.orders (total) values (9), (10);`)
      const batch = (limit: number) => readOutboxBatch(owner.db, 'changes', [], limit, 10_000)
      expect((await readOutbox(owner.db, 'changes', [], 2)).map((row) => row.id)).toEqual(['9', '10'])
      expect((await batch(1)).rows.map((row) => row.id)).toEqual(['9'])
      expect((await batch(2)).rows.map((row) => row.id)).toEqual(['9', '10'])
    } finally {
      await owner.close()
    }
  })

  // On the database the scenarios left migrated.
  it('captures the writes of a role without rights on the changes schema, as another service writes', async () => {
    const owner = await freshDatabase()
    const outsider = `outsider_${id}`
    await owner.exec(`
      create role "${outsider}" login password 'outsider';
      grant usage on schema sales to "${outsider}";
      grant select, insert, update on sales.orders to "${outsider}";
      truncate changes.outbox;
      delete from jobs.job where name = 'changes.dispatch';`)
    const url = new URL(databaseUrl(`changes_${id}`))
    url.username = outsider
    url.password = 'outsider'
    const writer = await freshDatabase(url.toString())
    await sql`insert into sales.orders (total) values (41)`.execute(writer.db)
    await expect(sql`select count(*) from changes.outbox`.execute(writer.db)).rejects.toThrow('permission denied for schema changes')
    await writer.close()
    expect((await raised(owner.db)).map((change) => [change.events, change.actor, change.after?.total])).toEqual([[['orders.created'], null, '41.00']])
    // Its dispatch job too, though it has no rights on the jobs schema either.
    expect(await dispatchJobs(owner.db)).toBe(1)
    await owner.exec(`drop owned by "${outsider}"`)
    await owner.close()
  })
})

import type { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { captureSchemaSql } from '@protobase/server/internal/migrations'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs, type PostgresDatabase } from '../../test-support/postgres-database'
import { messageOf, walDuring, type WalMessage, type WalRecord } from '../../test-support/wal-records'

// The logical messages a reader of the WAL maps changes by. Each check follows the records of one transaction, found
// by its message.

const orders = resource('orders').table('orders').fields({ id: f.integer().readOnly(), status: f.text() }).primaryKey((r) => r.id)

describe.skipIf(!(await postgresTemplateReady('jobs')))('the change stream messages on Postgres', () => {
  let pg: PostgresDatabase
  let db: Kysely<any>
  let admin: Awaited<ReturnType<typeof createAdmin>>
  // A user id no other database's writes name.
  const writer = `writer-${crypto.randomUUID()}`

  beforeAll(async () => {
    pg = await openPostgresDatabase('jobs')
    db = pg.db
    await pg.exec('create extension if not exists pg_walinspect')
    await pg.exec('create table orders (id integer generated always as identity primary key, status text not null)')
    await pg.exec(captureSchemaSql([orders.toModel()], { stream: true }))
    admin = await createAdmin({ resources: [orders], db, authenticate: () => ({ user: { id: writer, roles: ['admin'] } }), options: { statementTimeoutMs } })
  })

  afterAll(async () => {
    await pg?.close()
  })

  // The records of the transaction whose message `pick` finds, as `<manager> <type>`, its messages by prefix.
  const transactionOf = (records: WalRecord[], pick: (message: WalMessage) => boolean) => {
    const message = records.map(messageOf).find((found) => found && pick(found))
    if (!message) throw new Error('No such message in the WAL')
    const own = records.filter((record) => record.xid === message.xid)
    return { kinds: own.map((record) => `${record.resource_manager} ${record.record_type}`), messages: own.flatMap((record) => messageOf(record) ?? []) }
  }

  const createOrder = async () => {
    const response = await admin.request('/api/v1/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'open' }) })
    expect(response.status).toBe(201)
  }
  const byWriter = (message: WalMessage) => message.prefix === 'protobase_actor' && JSON.stringify(message.content).includes(writer)

  it("emits the writer's protobase_actor message in the write's transaction, before its rows", async () => {
    const records = await walDuring(db, createOrder)
    const { kinds, messages } = transactionOf(records, byWriter)
    expect(messages).toEqual([expect.objectContaining({ prefix: 'protobase_actor', content: { id: writer, roles: ['admin'] } })])
    // The row's insert is `INSERT` or, on a new page, `INSERT+INIT`.
    const inserted = kinds.findIndex((kind) => kind.startsWith('Heap INSERT'))
    expect(kinds.indexOf('LogicalMessage MESSAGE')).toBeLessThan(inserted)
    expect(inserted).toBeGreaterThan(-1)
    expect(kinds.at(-1)).toBe('Transaction COMMIT')
  })

  it('emits a protobase_ddl message for each command a schema change runs and a protobase_drop one for each object it drops', async () => {
    const records = await walDuring(db, async () => {
      await pg.exec('alter table orders add column note text')
      await pg.exec('create table scratch (id integer primary key)')
      await pg.exec('drop table scratch')
    })
    const altered = transactionOf(records, (message) => message.prefix === 'protobase_ddl' && (message.content as { object_identity: string }).object_identity === 'public.orders')
    expect(altered.messages.map((message) => message.content)).toEqual([{ command_tag: 'ALTER TABLE', object_type: 'table', schema_name: 'public', object_identity: 'public.orders' }])
    expect(altered.kinds.at(-1)).toBe('Transaction COMMIT')
    const dropped = transactionOf(records, (message) => message.prefix === 'protobase_drop' && (message.content as { object_identity: string }).object_identity === 'public.scratch')
    expect(dropped.messages.map((message) => message.content)).toContainEqual({ object_type: 'table', schema_name: 'public', object_identity: 'public.scratch' })
    expect(dropped.messages.every((message) => message.prefix === 'protobase_drop')).toBe(true)
  })

  it('reads the WAL of a write after a checkpoint, which removes the segments nothing holds', async () => {
    const records = await walDuring(db, async () => {
      await createOrder()
      await pg.exec('select pg_switch_wal()')
      await pg.exec('checkpoint')
    })
    expect(transactionOf(records, byWriter).kinds.at(-1)).toBe('Transaction COMMIT')
  })

  it('fails with the error of the read itself, on which Postgres drops the slot', async () => {
    await expect(walDuring(db, () => pg.exec('drop extension pg_walinspect'))).rejects.toThrow('function pg_get_wal_records_info(pg_lsn, pg_lsn) does not exist')
    await pg.exec('create extension pg_walinspect')
  })
})

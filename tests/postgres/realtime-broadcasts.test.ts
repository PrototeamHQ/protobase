import { randomBytes } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { realtimeSchemaSql } from '../../packages/cli/src/supabase/realtime-schema'
import { realtimeBroadcastsModule } from '../../packages/server/src/realtime/broadcasts-module'
import { noInput } from '../../packages/server/src/schema-modules/schema-module'
import { broadcastChangesFunctionSql, broadcastPrefix, broadcastsSchemaSql, sendFunctionSql } from '../../packages/server/src/realtime/broadcasts-schema-sql'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'

// realtime.send() and realtime.broadcast_changes() as the app's migration writes them, on real Postgres with logical
// replication: each committed call is one transactional protobase_broadcast message, whatever role makes it, read here
// from a test_decoding slot as the changes service reads them; a rolled-back one sends nothing, and realtime.messages
// stays empty.

// Making the slot waits for every transaction open on the server, other tests' too, such as the realtime channels
// test's running beside it.
vi.setConfig({ hookTimeout: 120_000 })

// Whether the server keeps logical replication; in CI a server without it fails the run.
const logicalReplication = async () => {
  if (!(await postgresTemplateReady('empty'))) return false
  const database = await openPostgresDatabase('empty')
  const { rows } = await sql<{ wal_level: string }>`show wal_level`.execute(database.db)
  await database.close()
  if (rows[0]!.wal_level === 'logical') return true
  if (process.env.CI) throw new Error("The tests' Postgres runs without wal_level = logical")
  return false
}

// Supabase's roles and realtime.messages, as an imported project has them, which only authorizes private channels now.
const supabaseLike = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
${broadcastsSchemaSql}
create table realtime.messages (topic text not null, extension text not null, payload jsonb, event text, private boolean, id uuid not null default gen_random_uuid() primary key);
${sendFunctionSql}
${broadcastChangesFunctionSql}
grant usage on schema realtime to anon, authenticated;
create table todos (id integer primary key, title text not null);
create function todos_broadcast() returns trigger security definer language plpgsql as $$
begin
  perform realtime.broadcast_changes('todos:' || coalesce(new.id, old.id), tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
  return null;
end
$$;
create trigger todos_broadcast after insert or update or delete on todos for each row execute function todos_broadcast();
`

describe.skipIf(!(await logicalReplication()))("the database's broadcasts as logical messages", () => {
  let pg: PostgresDatabase
  const slot = `broadcasts_${randomBytes(4).toString('hex')}`

  beforeAll(async () => {
    pg = await openPostgresDatabase('empty')
    await pg.exec(supabaseLike)
    await pg.exec(`select pg_create_logical_replication_slot('${slot}', 'test_decoding')`)
  })

  afterAll(async () => {
    await pg?.exec(`select pg_drop_replication_slot('${slot}')`)
    await pg?.close()
  })

  // The broadcast messages committed since the last read, in commit order, as test_decoding writes them. A slot reads
  // only the WAL flushed to disk, which a commit without synchronous_commit may not be yet: a flushing message first.
  const messages = async () => {
    await pg.exec("select pg_logical_emit_message(false, 'test_flush', '', true)")
    const { rows } = await sql<{ data: string }>`select data from pg_logical_slot_get_changes(${slot}, null, null)`.execute(pg.db)
    const prefix = `message: transactional: 1 prefix: ${broadcastPrefix}, sz: `
    return rows.filter((row) => row.data.startsWith(prefix)).map((row) => JSON.parse(row.data.slice(row.data.indexOf('content:') + 'content:'.length)) as Record<string, any>)
  }

  it('sends each committed call once, a trigger’s change and a visitor role’s too, and nothing for a rolled-back one', async () => {
    await pg.exec(`select realtime.send('{"x": 1}', 'cursor', 'room:1', false)`)
    await pg.exec(`begin; select realtime.send('{"x": 2}', 'cursor', 'room:1', false); rollback;`)
    await pg.exec(`insert into todos values (7, 'milk')`)
    await pg.exec(`begin; set local role anon; select realtime.send('{"x": 3}', 'cursor', 'room:1', false); commit;`)
    const sent = await messages()
    expect(sent).toEqual([
      { topic: 'room:1', event: 'cursor', payload: { x: 1, id: expect.any(String) }, private: false },
      { topic: 'todos:7', event: 'INSERT', payload: { operation: 'INSERT', table: 'todos', schema: 'public', record: { id: 7, title: 'milk' }, old_record: null, id: expect.any(String) }, private: true },
      { topic: 'room:1', event: 'cursor', payload: { x: 3, id: expect.any(String) }, private: false },
    ])
    const { rows } = await sql<{ count: number }>`select count(*)::int as count from realtime.messages`.execute(pg.db)
    expect(rows[0]!.count).toBe(0)
  })

  it('reads its own functions as there, and those a Supabase import made, which insert rows, as ones to write', async () => {
    expect(await realtimeBroadcastsModule.read(pg.db, noInput)).toEqual({ lastStep: 1, replaceables: { send: 1, broadcast_changes: 1 } })
    const imported = await openPostgresDatabase('empty')
    await imported.exec(supabaseLike.split('\n').filter((line) => line.startsWith('do $$')).join('\n'))
    await imported.exec(realtimeSchemaSql)
    expect(await realtimeBroadcastsModule.read(imported.db, noInput)).toEqual({ lastStep: 1, replaceables: {} })
    await imported.close()
  })

  it('keeps an id the payload has, and sends a private broadcast by default', async () => {
    await pg.exec(`select realtime.send('{"id": "m1"}', 'note', 'room:2')`)
    expect(await messages()).toEqual([{ topic: 'room:2', event: 'note', payload: { id: 'm1' }, private: true }])
  })
})

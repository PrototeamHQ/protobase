import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import type { Server } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAdaptorServer } from '@hono/node-server'
import { createClient } from '@supabase/supabase-js'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, vi } from 'vitest'
import type { RealtimeChangePayload, RealtimeSubscribeStatus } from '@protobase/client/realtime'
import { f, resource } from '@protobase/schema'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { createUser } from '../../packages/server/src/better-auth/users'
import { createAdmin } from '../../packages/server/src/create-admin'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { startJobs, type JobsRuntime } from '../../packages/server/src/jobs/runtime'
import { changesBinary } from '../../test-support/changes-binary'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { realtimeBinary } from '../../test-support/realtime-binary'

// supabase-js style channels from @protobase/client/realtime, loaded on demand beside supabase-js, against a real app,
// relay and changes service on real Postgres with logical replication. A table whose RLS policy compares the row with
// the caller's claims (class A) is followed live: a listener with a filter hears the inserts, updates and deletes of the
// rows its filter and the policy keep, typed as realtime-js hands them on, and nothing of the others. A table whose
// policy reads other rows (class B) and one whose policy reads the clock (class C) give no live token: they are read
// again instead, each said once in the console, and their new rows still arrive.
// The relay is the Protobase Realtime release protobase dev runs, the changes service the release
// test-support/changes-binary.ts pins.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 })

const origin = 'http://localhost:5173'
const secret = 'realtime-channels-secret-0123456789abc'
const password = 'correct horse battery'
const publishable = 'sb_publishable_realtime_channels_test'
const keys = { apiKey: 'channels-test-api-key-0123456789abcd', ticketKey: 'channels-test-ticket-key-0123456789a' }

const resources = [
  resource('todos').table('todos').fields({ id: f.integer().readOnly(), owner_id: f.text(), title: f.text(), done: f.boolean() }).primaryKey((r) => r.id).live(),
  resource('notes').table('notes').fields({ id: f.integer().readOnly(), team: f.text(), body: f.text() }).primaryKey((r) => r.id).live(),
  resource('events').table('events').fields({ id: f.integer().readOnly(), title: f.text(), published_at: f.timestamp() }).primaryKey((r) => r.id).live(),
  // The relay serves an app with at least one channel resource: an open one, which this test joins none of.
  resource('rooms').table('rooms').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id),
]

// Supabase's roles and auth.uid(), and a table of each class. Replica identity full, so a delete names the owner the
// todos policy reads, and the changes service sends it.
const tables = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns text language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '') $f$;
grant usage on schema auth to anon, authenticated;
create table todos (id integer generated always as identity primary key, owner_id text not null, title text not null, done boolean not null);
create index on todos (owner_id);
create index on todos (done);
alter table todos replica identity full;
alter table todos enable row level security;
create policy "own todos" on todos for select to authenticated using (owner_id = auth.uid());
create table members (team text not null, user_id text not null, primary key (team, user_id));
create table notes (id integer generated always as identity primary key, team text not null, body text not null);
alter table notes enable row level security;
create policy "team notes" on notes for select to authenticated using (exists (select 1 from members m where m.team = notes.team and m.user_id = auth.uid()));
create table events (id integer generated always as identity primary key, title text not null, published_at timestamptz not null);
alter table events enable row level security;
create policy "published events" on events for select to authenticated using (published_at <= now());
create table rooms (id integer generated always as identity primary key, name text not null);
grant usage on schema public to anon, authenticated;
grant select on todos, notes, members, events to authenticated;
`

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

// Whether the server keeps logical replication, which the changes service reads; in CI a server without it fails the run.
const logicalReplication = async () => {
  if (!(await postgresTemplateReady('auth'))) return false
  const database = await openPostgresDatabase('auth')
  const { rows } = await sql<{ wal_level: string }>`show wal_level`.execute(database.db)
  await database.close()
  if (rows[0]!.wal_level === 'logical') return true
  if (process.env.CI) throw new Error("The tests' Postgres runs without wal_level = logical, which the changes service needs")
  return false
}

describe.skipIf(!(await logicalReplication()))('realtime channels over the relay', () => {
  let pg: PostgresDatabase
  let dir: string
  let changes: ChildProcess
  let relay: ChildProcess
  let server: Server
  let runtime: JobsRuntime
  let appUrl: string
  const people: Record<'alice' | 'bob', string> = {} as never
  const errors: unknown[] = []
  // What the changes service and the relay wrote, shown when the test fails, as they run apart from it.
  const output: string[] = []
  const keep = (name: string, process: ChildProcess) => process.stderr?.on('data', (chunk: Buffer) => output.push(`${name}: ${String(chunk)}`))

  beforeAll(async () => {
    pg = await openPostgresDatabase('auth')
    const auth = createAuth({ database: { dialect: pg.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false })
    await auth.$context
    // The first user is an admin; the people after it read under the policies.
    await createUser(auth, { email: 'admin@example.com', password })
    for (const name of ['alice', 'bob'] as const) people[name] = String((await createUser(auth, { email: `${name}@example.com`, name, password })).id)
    await pg.exec(jobsSchemaSql())
    await pg.exec(tables)
    await pg.exec(`insert into members values ('red', '${people.alice}')`)
    await pg.exec('create publication protobase_changes for all tables')

    dir = await mkdtemp(path.join(tmpdir(), 'realtime-channels-'))
    const changesPort = await freePort()
    const relayPort = await freePort()
    const appPort = await freePort()
    const relayUrl = `http://127.0.0.1:${relayPort}`
    appUrl = `http://127.0.0.1:${appPort}`
    await writeFile(path.join(dir, 'cursor.key'), randomBytes(32).toString('base64url'))
    await writeFile(path.join(dir, 'relay.key'), randomBytes(32).toString('base64url'))
    const app = { name: 'chat', database_url: pg.url, slot: 'protobase_changes', publication: 'protobase_changes', tail_transactions: 1000, issuer: 'chat', key_files: [path.join(dir, 'cursor.key')], relay_key_files: [path.join(dir, 'relay.key')] }
    await writeFile(path.join(dir, 'changes.json'), JSON.stringify({ listen: `127.0.0.1:${changesPort}`, apps: [app] }))
    await writeFile(
      path.join(dir, 'apps.json'),
      JSON.stringify({
        changes: [{ id: 'changes', url: `ws://127.0.0.1:${changesPort}/relay`, key_file: path.join(dir, 'relay.key') }],
        apps: [{ id: 'chat', api_keys: [keys.apiKey], ticket_keys: [keys.ticketKey], origins: [origin], changes: 'changes', limits: { connections: 100, channels_per_ticket: 200, request_bytes: 65536 } }],
      }),
    )

    // The changes service's own schema, its table of ended sessions among it, without which reads give no live token.
    const binary = await changesBinary()
    const migrated = spawn(binary, ['--config', path.join(dir, 'changes.json'), '--migrate'], { stdio: 'inherit' })
    expect(await new Promise((resolve) => migrated.once('exit', resolve))).toBe(0)
    changes = spawn(binary, ['--config', path.join(dir, 'changes.json')], { stdio: ['ignore', 'ignore', 'pipe'] })
    keep('changes', changes)
    await vi.waitFor(async () => expect((await fetch(`http://127.0.0.1:${changesPort}/relay`).catch(() => undefined))?.status).toBe(401), { timeout: 10_000, interval: 100 })
    // Its stream starts once its slot is made, which waits for every transaction open on the server, other tests' too,
    // and has no confirmed position until then: until then it registers no live query.
    const made = async () => (await sql<{ made: boolean }>`select confirmed_flush_lsn is not null as made from pg_replication_slots where slot_name = 'protobase_changes' and database = current_database()`.execute(pg.db)).rows[0]?.made
    await vi.waitFor(async () => expect(await made()).toBe(true), { timeout: 90_000, interval: 200 })
    relay = spawn(await realtimeBinary(), [], { env: { PROTOBASE_REALTIME_APPS_FILE: path.join(dir, 'apps.json'), PROTOBASE_REALTIME_ADDR: `127.0.0.1:${relayPort}` }, stdio: ['ignore', 'ignore', 'pipe'] })
    keep('relay', relay)
    await vi.waitFor(async () => expect((await fetch(`${relayUrl}/health`).catch(() => undefined))?.status).toBe(200), { timeout: 10_000, interval: 100 })

    const admin = createAdmin({
      resources,
      db: pg.db,
      authenticate: betterAuthAuthenticator({ auth }),
      auth,
      // No proxy in front of the app here: pages connect to the relay itself.
      realtime: { relay: { url: relayUrl, socketUrl: `${relayUrl.replace(/^http/, 'ws')}/socket`, app: 'chat', ...keys, channels: { rooms: {} } } },
      files: { storage: false },
      options: { apiKeys: { publishable_key: publishable }, onUnhandledError: (error) => errors.push(error) },
    })
    server = createAdaptorServer({ fetch: admin.fetch }) as Server
    await new Promise<void>((resolve) => server.listen(appPort, '127.0.0.1', resolve))
    // A ticket queues the job that closes its session's sockets once the session expires.
    runtime = await startJobs({ db: pg.db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    await runtime?.stop()
    server?.close()
    relay?.kill()
    if (changes && changes.exitCode === null) {
      const exited = new Promise((resolve) => changes.once('exit', resolve))
      changes.kill()
      await exited
    }
    // The slot holds the clone open: it goes before the database does.
    await pg?.exec("select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = 'protobase_changes' and database = current_database()")
    if (dir) await rm(dir, { recursive: true, force: true })
    await pg?.close()
    expect(errors).toEqual([])
  })

  it('follows a table its policy compares with the caller live, and reads the others again in its place', async () => {
    onTestFailed(() => console.error(output.join('')))
    // Alice signs in with supabase-js, against the app's own sign-in, and swaps its channels for these.
    const supabase = createClient(`${appUrl}/api/sb`, publishable, { auth: { persistSession: false } })
    const { data, error } = await supabase.auth.signInWithPassword({ email: 'alice@example.com', password })
    expect(error).toBeNull()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { createRealtimeClient } = await import('@protobase/client/realtime')
    const realtime = createRealtimeClient({ url: `${appUrl}/api/sb`, key: publishable, accessToken: async () => data.session!.access_token, pollInterval: 500 })

    const heard: Record<'todos' | 'notes' | 'events', RealtimeChangePayload[]> = { todos: [], notes: [], events: [] }
    const statuses: string[] = []
    const subscribe = (table: keyof typeof heard, filter?: string) =>
      realtime
        .channel(`my-${table}`)
        .on('postgres_changes', { event: '*', schema: 'public', table, ...(filter && { filter }) }, (payload) => heard[table].push(payload))
        .subscribe((status: RealtimeSubscribeStatus, failure?: Error) => statuses.push(failure ? `${table} ${status}: ${failure.message}` : `${table} ${status}`))
    const channels = [subscribe('todos', 'done=eq.false'), subscribe('notes'), subscribe('events')]
    await vi.waitFor(() => expect([...statuses].sort()).toEqual(['events SUBSCRIBED', 'notes SUBSCRIBED', 'todos SUBSCRIBED']), { timeout: 20_000, interval: 100 })
    expect(warned.mock.calls.map(([text]) => String(text)).sort()).toEqual([
      expect.stringContaining('public.events is read again regularly instead of changing live: its policy "published events" compares an expression with <='),
      expect.stringContaining('public.notes is read again regularly instead of changing live: its policy "team notes" reads other rows with EXISTS (...)'),
    ])

    // Bob's todo, and Alice's done one, are not hers to hear: only the changes after them show they went by unheard.
    await sql`insert into todos (owner_id, title, done) values (${people.bob}, 'bob''s', false)`.execute(pg.db)
    await sql`insert into todos (owner_id, title, done) values (${people.alice}, 'done already', true)`.execute(pg.db)
    const { rows } = await sql<{ id: number }>`insert into todos (owner_id, title, done) values (${people.alice}, 'milk', false) returning id`.execute(pg.db)
    const id = rows[0]!.id
    await sql`update todos set title = 'oat milk' where id = ${id}`.execute(pg.db)
    await sql`delete from todos where id = ${id}`.execute(pg.db)
    // A note of her team and one of another, and an event published and one not yet.
    await sql`insert into notes (team, body) values ('red', 'ours'), ('blue', 'theirs')`.execute(pg.db)
    await sql`insert into events (title, published_at) values ('out', now() - interval '1 hour'), ('soon', now() + interval '1 day')`.execute(pg.db)

    const row = { id, owner_id: people.alice, done: false }
    await vi.waitFor(() => expect(heard.todos).toHaveLength(3), { timeout: 20_000, interval: 100 })
    expect(heard.todos.map(({ eventType, schema, table, new: after, old, errors: failed }) => ({ eventType, schema, table, new: after, old, errors: failed }))).toEqual([
      { eventType: 'INSERT', schema: 'public', table: 'todos', new: { ...row, title: 'milk' }, old: {}, errors: null },
      { eventType: 'UPDATE', schema: 'public', table: 'todos', new: { ...row, title: 'oat milk' }, old: { ...row, title: 'milk' }, errors: null },
      { eventType: 'DELETE', schema: 'public', table: 'todos', new: {}, old: { ...row, title: 'oat milk' }, errors: null },
    ])
    await vi.waitFor(() => expect(heard.notes.length + heard.events.length).toBe(2), { timeout: 20_000, interval: 100 })
    expect(heard.notes.map(({ eventType, new: after }) => ({ eventType, new: after }))).toEqual([{ eventType: 'INSERT', new: { id: expect.any(Number), team: 'red', body: 'ours' } }])
    expect(heard.events.map(({ eventType, new: after }) => ({ eventType, title: after.title }))).toEqual([{ eventType: 'INSERT', title: 'out' }])

    for (const channel of channels) expect(await realtime.removeChannel(channel)).toBe('ok')
    expect(statuses.filter((status) => status.endsWith('CLOSED'))).toHaveLength(3)
    warned.mockRestore()
  })
})

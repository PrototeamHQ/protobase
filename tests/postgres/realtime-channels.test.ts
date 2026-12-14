import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAdaptorServer } from '@hono/node-server'
import { createClient } from '@supabase/supabase-js'
import { sql } from 'kysely'
import { EncryptJWT } from 'jose'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, vi } from 'vitest'
import type { RealtimeBroadcastPayload, RealtimeChangePayload, RealtimeSubscribeStatus } from '@protobase/client/realtime'
import { f, resource } from '@protobase/schema'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { createUser } from '../../packages/server/src/better-auth/users'
import { createAdmin } from '../../packages/server/src/create-admin'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { startJobs, type JobsRuntime } from '../../packages/server/src/jobs/runtime'
import { broadcastChangesFunctionSql, broadcastsSchemaSql, sendFunctionSql } from '../../packages/server/src/realtime/broadcasts-schema-sql'
import { supabaseChannelPrefixes } from '../../packages/server/src/relay/supabase-channels'
import { liveAccessSchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { changesBinary } from '../../test-support/changes-binary'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { realtimeBinary } from '../../test-support/realtime-binary'

// supabase-js style channels from @protobase/client/realtime, loaded on demand beside supabase-js, against a real app,
// relay and changes service on real Postgres with logical replication. A table whose RLS policy compares the row with
// the caller's claims (class A) is followed live: a listener with a filter hears the inserts, updates and deletes of the
// rows its filter and the policy keep, typed as realtime-js hands them on, and nothing of the others. A table whose
// policy reads other rows (class B) and one whose policy reads the clock (class C) give no live token: they are read
// again instead, each said once in the console, and their new rows still arrive. Pages broadcast and keep their presence
// on a topic's open relay channels, a private topic joins as the policies on realtime.messages allow, and the database's
// broadcasts, from SQL and from a trigger, reach them through the changes service once committed, and never rolled back.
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
${broadcastsSchemaSql}
create table realtime.messages (topic text not null, extension text not null, payload jsonb, event text, private boolean,
  updated_at timestamp not null default now(), inserted_at timestamp not null default now(), id uuid not null default gen_random_uuid(), primary key (id, inserted_at));
create function realtime.topic() returns text language sql stable as $f$ select nullif(current_setting('realtime.topic', true), '')::text $f$;
alter table realtime.messages enable row level security;
grant usage on schema realtime to anon, authenticated;
grant select, insert on realtime.messages to anon, authenticated;
${sendFunctionSql}
${broadcastChangesFunctionSql}
create table orders (id integer generated always as identity primary key, item text not null);
create function orders_broadcast() returns trigger security definer language plpgsql as $$
begin
  perform realtime.broadcast_changes('vault', tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
  return null;
end
$$;
create trigger orders_broadcast after insert on orders for each row execute function orders_broadcast();
`

// The vault's policies on realtime.messages: alice alone hears and speaks there.
const vaultPolicies = (alice: string) => `
create policy "alice hears the vault" on realtime.messages for select to authenticated using (realtime.topic() = 'vault' and (select auth.uid()) = '${alice}');
create policy "alice speaks in the vault" on realtime.messages for insert to authenticated with check (realtime.topic() = 'vault' and (select auth.uid()) = '${alice}');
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
  // The changes service's slot, its own for each run, as slot names are the server's and other runs may share it.
  const slot = `realtime_channels_${randomBytes(4).toString('hex')}`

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
    await pg.exec(vaultPolicies(people.alice))
    // The access id the live tokens carry, which a release's migrate records.
    await pg.exec(liveAccessSchemaSql())
    await pg.exec("insert into relay.live_access (id, config) values ('a1', '')")
    await pg.exec('create publication protobase_changes for all tables')

    dir = await mkdtemp(path.join(tmpdir(), 'realtime-channels-'))
    const changesPort = await freePort()
    const relayPort = await freePort()
    const relayUrl = `http://127.0.0.1:${relayPort}`
    const changesKey = randomBytes(32)
    await writeFile(path.join(dir, 'cursor.key'), changesKey.toString('base64url'))
    await writeFile(path.join(dir, 'relay.key'), randomBytes(32).toString('base64url'))
    const app = { name: 'chat', database_url: pg.url, slot, publication: 'protobase_changes', tail_transactions: 1000, issuer: 'chat', key_files: [path.join(dir, 'cursor.key')], relay_key_files: [path.join(dir, 'relay.key')], store: { kind: 'postgres', url: pg.url } }
    await writeFile(path.join(dir, 'changes.json'), JSON.stringify({ listen: `127.0.0.1:${changesPort}`, apps: [app] }))
    await writeFile(
      path.join(dir, 'apps.json'),
      JSON.stringify({
        changes: [{ id: 'changes', url: `ws://127.0.0.1:${changesPort}/relay`, key_file: path.join(dir, 'relay.key') }],
        apps: [
          {
            id: 'chat',
            api_keys: [keys.apiKey],
            ticket_keys: [keys.ticketKey],
            origins: [origin],
            changes: 'changes',
            open_channels: { prefixes: Object.values(supabaseChannelPrefixes), bytes_per_second: 10 * 1024 * 1024 },
            limits: { connections: 100, channels_per_ticket: 200, request_bytes: 65536 },
          },
        ],
      }),
    )

    // The changes service's own schema, its table of ended sessions among it, without which reads give no live token.
    const binary = await changesBinary()
    // Each process that cannot start, such as a binary that is missing, fails the setup with why.
    const migrated = spawn(binary, ['--config', path.join(dir, 'changes.json'), '--migrate'], { stdio: 'inherit' })
    expect((await once(migrated, 'exit'))[0]).toBe(0)
    changes = spawn(binary, ['--config', path.join(dir, 'changes.json')], { stdio: ['ignore', 'ignore', 'pipe'] })
    await once(changes, 'spawn')
    keep('changes', changes)
    await vi.waitFor(async () => expect((await fetch(`http://127.0.0.1:${changesPort}/relay`).catch(() => undefined))?.status).toBe(401), { timeout: 10_000, interval: 100 })
    // Its stream starts once its slot is made, which waits for every transaction open on the server, other tests' too,
    // and has no confirmed position until then: until then it registers no live query.
    const made = async () => (await sql<{ made: boolean }>`select confirmed_flush_lsn is not null as made from pg_replication_slots where slot_name = ${slot} and database = current_database()`.execute(pg.db)).rows[0]?.made
    await vi.waitFor(async () => expect(await made()).toBe(true), { timeout: 90_000, interval: 200 })
    // The database's broadcasts go to the relay's channels of their topics, as a host that runs the service sets it up.
    const destinations = await new EncryptJWT({
      destinations: [{ name: 'broadcasts', relay: { url: `http://127.0.0.1:${relayPort}/apps/chat/publish`, key: keys.apiKey, prefixes: { public: supabaseChannelPrefixes.public, private: supabaseChannelPrefixes.private } }, retry: { tries: 3, at_limit: 'dead_letter' } }],
    })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'JWT' })
      .setIssuer('chat')
      .setIssuedAt()
      .encrypt(changesKey)
    const put = await fetch(`http://127.0.0.1:${changesPort}/apps/chat/destinations`, { method: 'PUT', headers: { 'content-type': 'application/jose' }, body: destinations })
    expect(put.status, await put.text()).toBeLessThan(300)
    relay = spawn(await realtimeBinary(), [], { env: { PROTOBASE_REALTIME_APPS_FILE: path.join(dir, 'apps.json'), PROTOBASE_REALTIME_ADDR: `127.0.0.1:${relayPort}` }, stdio: ['ignore', 'ignore', 'pipe'] })
    await once(relay, 'spawn')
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
      options: { supabaseApi: true, apiKeys: { publishable_key: publishable }, onUnhandledError: (error) => errors.push(error) },
      liveAccess: 'a1',
    })
    server = createAdaptorServer({ fetch: admin.fetch }) as Server
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    appUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    // A ticket queues the job that closes its session's sockets once the session expires.
    runtime = await startJobs({ db: pg.db, jobs: admin.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    // Each step is tried whatever the ones before did, and the first that failed fails the teardown.
    const steps = [
      async () => runtime?.stop(),
      async () => void server?.close(),
      async () => void relay?.kill(),
      async () => {
        if (!changes || changes.exitCode !== null || changes.signalCode !== null) return
        const exited = once(changes, 'exit')
        changes.kill()
        await exited
      },
      // The slot holds the clone open: it goes before the database does.
      async () => {
        if (!pg) return
        // Once Postgres saw the service leave it.
        const active = async () => (await sql<{ active: boolean }>`select active from pg_replication_slots where slot_name = ${slot}`.execute(pg.db)).rows[0]?.active
        await vi.waitFor(async () => expect(await active()).not.toBe(true), { timeout: 10_000, interval: 100 })
        await pg.exec(`select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = '${slot}' and database = current_database()`)
      },
      async () => dir && rm(dir, { recursive: true, force: true }),
      async () => pg?.close(),
    ]
    const failures: unknown[] = []
    for (const step of steps) await step().catch((error: unknown) => failures.push(error))
    if (failures.length > 0) throw failures[0]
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

  it("broadcasts and keeps presence on a topic's relay channels, joins a private one as its policies allow, and hears the database's broadcasts", async () => {
    onTestFailed(() => console.error(output.join('')))
    const { createRealtimeClient } = await import('@protobase/client/realtime')
    const signIn = async (email: string) => {
      const supabase = createClient(`${appUrl}/api/sb`, publishable, { auth: { persistSession: false } })
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      expect(error).toBeNull()
      return createRealtimeClient({ url: `${appUrl}/api/sb`, key: publishable, accessToken: async () => data.session!.access_token })
    }
    const alice = await signIn('alice@example.com')
    const bob = await signIn('bob@example.com')
    // A visitor, with the publishable key alone.
    const visitor = createRealtimeClient({ url: `${appUrl}/api/sb`, key: publishable })

    const statuses: string[] = []
    const onStatus = (name: string) => (status: RealtimeSubscribeStatus, failure?: Error) => statuses.push(failure ? `${name} ${status}: ${failure.message}` : `${name} ${status}`)
    const heard: Record<'aliceLobby' | 'visitorLobby' | 'aliceVault', RealtimeBroadcastPayload[]> = { aliceLobby: [], visitorLobby: [], aliceVault: [] }
    const aliceLobby = alice
      .channel('lobby', { config: { broadcast: { self: true, ack: true }, presence: { key: 'alice' } } })
      .on('broadcast', { event: '*' }, (payload) => heard.aliceLobby.push(payload))
      .subscribe(onStatus('alice lobby'))
    const visitorLobby = visitor
      .channel('lobby', { config: { presence: { key: 'visitor' } } })
      .on('broadcast', { event: '*' }, (payload) => heard.visitorLobby.push(payload))
      .subscribe(onStatus('visitor lobby'))
    const aliceVault = alice
      .channel('vault', { config: { private: true } })
      .on('broadcast', { event: '*' }, (payload) => heard.aliceVault.push(payload))
      .subscribe(onStatus('alice vault'))
    bob.channel('vault', { config: { private: true } }).subscribe(onStatus('bob vault'))
    await vi.waitFor(() => expect([...statuses].sort()).toHaveLength(4), { timeout: 20_000, interval: 100 })
    expect([...statuses].sort()).toEqual([
      'alice lobby SUBSCRIBED',
      'alice vault SUBSCRIBED',
      'bob vault CHANNEL_ERROR: Unauthorized: You do not have permissions to read from this Channel topic: vault',
      'visitor lobby SUBSCRIBED',
    ])

    // Alice hears her own broadcast, as self asks, once the relay took it; the visitor's reaches her, an anonymous send.
    expect(await aliceLobby.send({ type: 'broadcast', event: 'cursor', payload: { x: 1 } })).toBe('ok')
    expect(await visitorLobby.send({ type: 'broadcast', event: 'wave', payload: { hi: true } })).toBe('ok')
    await vi.waitFor(() => expect(heard.visitorLobby).toEqual([{ type: 'broadcast', event: 'cursor', payload: { x: 1 } }]), { timeout: 10_000, interval: 50 })
    await vi.waitFor(() => expect(heard.aliceLobby).toEqual([{ type: 'broadcast', event: 'cursor', payload: { x: 1 } }, { type: 'broadcast', event: 'wave', payload: { hi: true } }]), { timeout: 10_000, interval: 50 })

    // Both list their presence, and each sees the other's.
    expect(await aliceLobby.track({ name: 'Alice' })).toBe('ok')
    expect(await visitorLobby.track({ name: 'Visitor' })).toBe('ok')
    const present = { alice: [{ presence_ref: expect.any(String), name: 'Alice' }], visitor: [{ presence_ref: expect.any(String), name: 'Visitor' }] }
    await vi.waitFor(() => expect(aliceLobby.presenceState()).toEqual(present), { timeout: 10_000, interval: 50 })
    await vi.waitFor(() => expect(visitorLobby.presenceState()).toEqual(present), { timeout: 10_000, interval: 50 })
    expect(await visitorLobby.untrack()).toBe('ok')
    await vi.waitFor(() => expect(Object.keys(aliceLobby.presenceState())).toEqual(['alice']), { timeout: 10_000, interval: 50 })

    // The database's: a public one from SQL, a private one, one rolled back, and a trigger's, each sent as it commits.
    heard.aliceLobby.length = 0
    heard.visitorLobby.length = 0
    await pg.exec(`select realtime.send('{"n": 1}', 'note', 'lobby', false)`)
    await pg.exec(`begin; select realtime.send('{"n": 2}', 'note', 'vault'); rollback;`)
    await pg.exec(`select realtime.send('{"n": 3}', 'note', 'vault')`)
    await pg.exec(`insert into orders (item) values ('lamp')`)
    const note = (n: number) => ({ type: 'broadcast', event: 'note', payload: { n, id: expect.any(String) } })
    await vi.waitFor(
      () => {
        expect(heard.aliceVault).toHaveLength(2)
        expect(heard.aliceLobby).toHaveLength(1)
        expect(heard.visitorLobby).toHaveLength(1)
      },
      { timeout: 20_000, interval: 50 },
    )
    expect(heard.aliceVault).toEqual([
      note(3),
      { type: 'broadcast', event: 'INSERT', payload: { operation: 'INSERT', table: 'orders', schema: 'public', record: { id: expect.any(Number), item: 'lamp' }, old_record: null, id: expect.any(String) } },
    ])
    expect(heard.aliceLobby).toEqual([note(1)])
    expect(heard.visitorLobby).toEqual([note(1)])
    const { rows } = await sql<{ count: number }>`select count(*)::int as count from realtime.messages`.execute(pg.db)
    expect(rows[0]!.count).toBe(0)

    for (const client of [alice, bob, visitor]) await client.removeAllChannels()
  })
})

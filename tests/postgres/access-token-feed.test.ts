import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { createAdaptorServer } from '@hono/node-server'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createClient, type LiveChange } from '@protobase/client'
import { defineRoles, f, resource, where } from '@protobase/schema'
import { withAnonymous } from '../../packages/server/src/anonymous'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { addMember, createOrganization } from '../../packages/server/src/better-auth/organizations/host'
import { createUser } from '../../packages/server/src/better-auth/users'
import { relayClientEvents } from '../../packages/server/src/relay/client-events'
import { captureSchemaSql } from '../../packages/server/src/changes/capture-schema-sql'
import { createAdmin } from '../../packages/server/src/create-admin'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { startJobs, type JobsRuntime } from '../../packages/server/src/jobs/runtime'
import { liveTokenKey } from '../../packages/server/src/live/token/live-key'
import { liveAccessSchemaSql, relaySchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { changesBinary } from '../../test-support/changes-binary'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { realtimeBinary } from '../../test-support/realtime-binary'

// A backend follows every change of two resources with a personal access token, the app's API key, through
// `client.relay.live`, on the whole stack: real Postgres with logical replication, protobase-changes reading its WAL,
// and the relay. It hears each insert, update and delete of both, and nothing once the key is revoked: the relay closes
// its socket, the changes service ends its live queries, and the app gives it no new ticket.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 })

const origin = 'http://localhost:5173'
const password = 'correct horse battery'
const keys = { apiKey: 'feed-test-api-key-0123456789abcdef01', ticketKey: 'feed-test-ticket-key-0123456789abcdef' }
const resources = [
  resource('rooms').table('rooms').fields({ id: f.integer(), workspace: f.text(), readers: f.json().optional() })
    .primaryKey((r) => r.id).tenant((r) => r.workspace).access({ read: (ctx) => where.has('readers', ctx.user!.id as string) }).live(),
  resource('notes').table('notes').fields({ id: f.integer(), room_id: f.relation('rooms').filterable(), body: f.text() })
    .primaryKey((r) => r.id).parent((r) => r.room_id, 'read').live(),
  // Direct messages: always a list, with no reach to the whole organization.
  resource('directs').table('directs').fields({ id: f.integer(), workspace: f.text(), people: f.json(), topic: f.text().optional() })
    .primaryKey((r) => r.id).tenant((r) => r.workspace).live(),
  resource('teams').table('teams').fields({ id: f.integer(), workspace: f.text() }).primaryKey((r) => r.id).tenant((r) => r.workspace).live(),
  resource('roster').table('roster').fields({ id: f.integer(), team: f.relation('teams'), person: f.text(), ended: f.timestamp().optional() })
    .primaryKey((r) => r.id).softDelete((r) => r.ended).live(),
  resource('customers').table('customers').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).live(),
  resource('orders').table('orders').fields({ id: f.integer().readOnly(), customer_id: f.relation('customers'), total: f.integer() }).primaryKey((r) => r.id).live(),
]
// The relay serves an app with a channel resource; the backend joins none.
const channels = { customers: {}, directs: { members: { field: 'people' } }, rooms: { members: { field: 'readers', organization: 'when-null' as const } }, teams: { members: { resource: 'roster', channel: 'team', user: 'person' } } }
const roles = defineRoles<'customers' | 'orders' | 'rooms' | 'notes'>({ admin: ['customers.read', 'orders.read', 'rooms.read', 'notes.read'], reader: ['rooms.read', 'notes.read'] })
const tables = `
create table rooms (id integer primary key, workspace text not null, readers jsonb, topic text);
create index on rooms (workspace);
create index on rooms using gin (readers);
create table notes (id integer primary key, room_id integer references rooms, body text not null);
create index on notes (room_id);
create table directs (id integer primary key, workspace text not null, people jsonb not null, topic text);
create index on directs (workspace);
create table teams (id integer primary key, workspace text not null);
create index on teams (workspace);
create table roster (id integer primary key, team integer references teams, person text not null, ended timestamptz);
create index on roster (team);
create index on roster (person);
create table customers (id integer generated always as identity primary key, name text not null);
create table orders (id integer generated always as identity primary key, customer_id integer not null references customers, total integer not null);
create index on orders (customer_id);
`

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

const logical = async () => {
  if (!(await postgresTemplateReady('auth'))) return false
  const probe = await openPostgresDatabase('auth')
  const { rows } = await sql<{ wal_level: string }>`show wal_level`.execute(probe.db)
  await probe.close()
  if (rows[0]!.wal_level === 'logical') return true
  if (process.env.CI) throw new Error('The test Postgres runs at wal_level replica: CI must restart it with wal_level = logical')
  return false
}

describe.skipIf(!(await logical()))('live queries and channel notices on the relay', () => {
  let pg: PostgresDatabase
  let dir: string
  let changes: ChildProcess
  let relay: ChildProcess
  let server: Server
  let runtime: JobsRuntime
  let app: ReturnType<typeof createAdmin>
  let appUrl: string
  let auth: ReturnType<typeof createAuth>
  let ana: string
  let ben: string
  const slot = `feed_${randomBytes(4).toString('hex')}`
  const errors: unknown[] = []

  const post = (route: string, cookie: string, body: unknown) =>
    app.request(`${origin}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify(body) })

  beforeAll(async () => {
    pg = await openPostgresDatabase('auth')
    auth = createAuth({ database: { dialect: pg.dialect, type: 'postgres' }, baseURL: origin, secret: 'feed-test-secret-0123456789abcdefghij', mailer: false, signInPerMinute: 10, roles: { reader: 'Reader' }, organizations: { default: { id: 'default', name: 'Default', slug: 'default' } }, personalAccessTokens: { prefix: 'shop_' } })
    await auth.$context
    ana = String((await createUser(auth, { email: 'ana@example.com', name: 'ana', password })).id)
    ben = String((await createUser(auth, { email: 'ben@example.com', name: 'ben', password })).id)
    await createUser(auth, { email: 'pat@example.com', name: 'pat', password, role: 'admin' })
    await createOrganization(auth, { id: 'shop', name: 'Shop', slug: 'shop', owner: 'ana@example.com' })
    await addMember(auth, { organization: 'shop', email: 'ben@example.com', appRoles: ['reader'] })
    const models = resources.map((entry) => entry.toModel())
    await pg.exec(jobsSchemaSql())
    await pg.exec(tables)
    await sql`insert into rooms values (1, 'shop', ${JSON.stringify([ana, ben])}), (2, 'shop', ${JSON.stringify([ana, ben])})`.execute(pg.db)
    await sql`insert into teams values (1, 'shop')`.execute(pg.db)
    await sql`insert into roster values (1, 1, ${ben}, null)`.execute(pg.db)
    await pg.exec(captureSchemaSql(models))
    // The access id the live tokens carry, which a release's migrate records.
    await pg.exec(liveAccessSchemaSql())
    await pg.exec("insert into relay.live_access (id, config) values ('a1', '')")
    await pg.exec(relaySchemaSql(auth, channels, models))
    await pg.exec('create publication protobase_changes for all tables')

    // The changes service opens the app's live tokens with the key the app seals them with, derived from the relay's
    // ticket key, and the relay connects to it with a key of their own.
    dir = await mkdtemp(path.join(tmpdir(), 'access-token-feed-'))
    await writeFile(path.join(dir, 'live.key'), Buffer.from(await liveTokenKey(keys.ticketKey)).toString('base64url'))
    await writeFile(path.join(dir, 'relay.key'), randomBytes(32).toString('base64url'))
    const changesPort = await freePort()
    const config = { listen: `127.0.0.1:${changesPort}`, apps: [{ name: 'shop', database_url: pg.url, slot, publication: 'protobase_changes', tail_transactions: 1000, issuer: 'shop', key_files: [path.join(dir, 'live.key')], relay_key_files: [path.join(dir, 'relay.key')] }] }
    await writeFile(path.join(dir, 'changes.json'), JSON.stringify(config))
    const binary = await changesBinary()
    // Its revocations table, which the app's triggers write.
    await promisify(execFile)(binary, ['--config', path.join(dir, 'changes.json'), '--migrate'])
    changes = spawn(binary, ['--config', path.join(dir, 'changes.json')], { stdio: 'ignore' })
    // Its stream starts once its slot is made, which waits for every transaction open on the server, other tests' too,
    // and has no confirmed position until then: until then it registers no live query.
    const made = async () => (await sql<{ made: boolean }>`select confirmed_flush_lsn is not null as made from pg_replication_slots where slot_name = ${slot} and database = current_database()`.execute(pg.db)).rows[0]?.made
    await vi.waitFor(async () => expect(await made()).toBe(true), { timeout: 90_000, interval: 200 })

    const relayPort = await freePort()
    const relayUrl = `http://127.0.0.1:${relayPort}`
    const services = [{ id: 'changes', url: `ws://127.0.0.1:${changesPort}/relay`, key_file: path.join(dir, 'relay.key') }]
    await writeFile(path.join(dir, 'apps.json'), JSON.stringify({ changes: services, apps: [{ id: 'shop', api_keys: [keys.apiKey], ticket_keys: [keys.ticketKey], origins: [origin], client_events: relayClientEvents(channels, new Set(['directs'])), changes: 'changes', limits: { connections: 100, channels_per_ticket: 200, request_bytes: 65536 } }] }))
    relay = spawn(await realtimeBinary(), [], { env: { PROTOBASE_REALTIME_APPS_FILE: path.join(dir, 'apps.json'), PROTOBASE_REALTIME_ADDR: `127.0.0.1:${relayPort}` }, stdio: 'ignore' })
    await vi.waitFor(async () => expect((await fetch(`${relayUrl}/apps/shop/sessions/close`, { method: 'POST' }).catch(() => undefined))?.status).toBe(401), { timeout: 10_000, interval: 100 })

    app = createAdmin({
      resources,
      db: pg.db,
      authenticate: withAnonymous(betterAuthAuthenticator({ auth }), roles),
      auth,
      realtime: { relay: { url: relayUrl, socketUrl: `${relayUrl.replace(/^http/, 'ws')}/socket`, app: 'shop', ...keys, channels } },
      options: { roles, onUnhandledError: (error) => errors.push(error) },
      liveAccess: 'a1',
    })
    const appPort = await freePort()
    appUrl = `http://127.0.0.1:${appPort}`
    server = createAdaptorServer({ fetch: app.fetch }) as Server
    await new Promise<void>((resolve) => server.listen(appPort, '127.0.0.1', resolve))
    // The jobs close a revoked token's sockets on the relay.
    runtime = await startJobs({ db: pg.db, jobs: app.jobs, pollSeconds: 0.5, shutdownSeconds: 5, onError: (error) => errors.push(error) })
  })

  afterAll(async () => {
    await runtime?.stop()
    relay?.kill()
    if (changes && changes.exitCode === null && changes.signalCode === null) {
      const exited = new Promise((resolve) => changes.once('exit', resolve))
      changes.kill()
      await exited
    }
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)))
    // A slot holds the WAL and its database: it goes before the clone does, once Postgres saw the service leave it.
    if (pg) {
      const active = async () => (await sql<{ active: boolean }>`select active from pg_replication_slots where slot_name = ${slot}`.execute(pg.db)).rows[0]?.active
      await vi.waitFor(async () => expect(await active()).not.toBe(true), { timeout: 10_000, interval: 100 })
      await sql`select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = ${slot}`.execute(pg.db)
    }
    if (dir) await rm(dir, { recursive: true, force: true })
    await pg?.close()
    expect(errors).toEqual([])
  })

  it('hears every insert, update and delete of both resources until the key is revoked', async () => {
    const signedIn = await post('/api/auth/sign-in/email', '', { email: 'ana@example.com', password })
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    const created = await post('/api/auth/account/personal-access-tokens/create', cookie, { name: 'Sync' })
    expect(created.status, await created.clone().text()).toBe(200)
    const { token: apiKey, personalAccessToken } = (await created.json()) as { token: string; personalAccessToken: { id: string } }

    // The backend, as the docs show it.
    const client = createClient({ baseUrl: `${appUrl}/api/v1`, token: async () => apiKey })
    const heard: LiveChange[] = []
    const stop = client.relay.live({ resources: ['customers', 'orders'], onChanges: (changes) => heard.push(...changes) })
    // A query that joins tells its resource changed, with no key, as it may have missed what came before it.
    await vi.waitFor(() => expect(heard.filter((change) => change.key === '').map((change) => change.resource).sort()).toEqual(['customers', 'orders']), { timeout: 20_000, interval: 100 })
    const keyed = () => heard.filter((change) => change.key !== '')

    await sql`insert into customers (name) values ('Acme')`.execute(pg.db)
    await sql`insert into orders (customer_id, total) values (1, 100)`.execute(pg.db)
    await sql`update customers set name = 'Acme Inc' where id = 1`.execute(pg.db)
    await sql`update orders set total = 120 where id = 1`.execute(pg.db)
    await sql`delete from orders where id = 1`.execute(pg.db)
    await sql`delete from customers where id = 1`.execute(pg.db)
    await vi.waitFor(
      () =>
        expect(keyed()).toEqual([
          { resource: 'customers', key: '1', operation: 'create' },
          { resource: 'orders', key: '1', operation: 'create' },
          { resource: 'customers', key: '1', operation: 'update' },
          { resource: 'orders', key: '1', operation: 'update' },
          { resource: 'orders', key: '1', operation: 'delete' },
          { resource: 'customers', key: '1', operation: 'delete' },
        ]),
      { timeout: 20_000, interval: 100 },
    )

    const revoked = await post('/api/auth/account/personal-access-tokens/revoke', cookie, { id: personalAccessToken.id })
    expect(revoked.status).toBe(200)
    // The relay closed its socket, and the app gives the key no new ticket.
    await vi.waitFor(() => expect(client.relay.status()).toBe('ended'), { timeout: 20_000, interval: 100 })
    expect((await fetch(`${appUrl}/api/relay/ticket`, { method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: '{}' })).status).toBe(401)

    // A change after the revocation reaches it no more, while one before it, through the same changes service, did.
    const before = keyed().length
    await sql`insert into customers (name) values ('Initech')`.execute(pg.db)
    await new Promise((resolve) => setTimeout(resolve, 2000))
    expect(keyed()).toHaveLength(before)
    stop()
  })

  it('ends a removed reader’s live query in commit order, rejoins with the remaining rooms and enforces organization departures on both feeds', async ({ onTestFinished }) => {
    const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 50 })
    const page = async (name: string) => {
      const signedIn = await post('/api/auth/sign-in/email', '', { email: `${name}@example.com`, password })
      const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
      const { token } = (await (await app.request(`${origin}/api/auth/token`, { headers: { cookie, origin } })).json()) as { token: string }
      const headers = { authorization: `Bearer ${token}`, origin }
      const first = await app.request(`${origin}/api/v1/notes?page_size=1&estimate=false`, { headers: { ...headers, prefer: 'live' } })
      expect(first.status, name + ' ' + await first.clone().text()).toBe(200)
      expect(first.headers.get('protobase-live'), name + ' ' + await first.clone().text()).toBeTruthy()
      const ticket = await app.request(`${origin}/api/relay/ticket`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' })
      expect(ticket.status, name + ' ' + await ticket.clone().text()).toBe(200)
      expect(((await ticket.json()) as { channels: string[] }).channels.sort()).toEqual(name === 'ana' ? ['people', 'rooms/1', 'rooms/2'] : ['people', 'rooms/1', 'rooms/2', 'teams/1'])
      const client = createClient({ baseUrl: `${appUrl}/api/v1`, token: async () => token })
      const changes: string[] = []
      const notices: string[] = []
      const joined: string[] = []
      const ends: unknown[] = []
      const values: string[] = []
      onTestFinished(client.relay.follow({
        onJoined: (channel) => joined.push(channel),
        onNotice: (notice) => { if (notice.resource === 'notes') notices.push(notice.key) },
        onLive: ({ event, payload }) => {
          if (event === 'phx_close') ends.push(payload.reason)
          if (event === 'change') values.push(...(payload.changes as { new: { body: string } }[]).map((change) => change.new.body))
        },
      }))
      onTestFinished(client.relay.live({ resources: ['notes'], onChanges: (batch) => changes.push(...batch.map((change) => change.key)) }))
      await until(() => expect(changes).toEqual(['']))
      return { values, notices, joined, ends, changes, headers, relay: client.relay }
    }
    const note = (id: number, room: number) => sql`insert into notes values (${id}, ${room}, ${'note ' + id})`.execute(pg.db)
    const advanceRechecks = async () => {
      expect((await runtime.drain(20)).drained).toBe(true)
      const due = await sql`update jobs.job set start_after = now() where name = 'relay.people-recheck'
        and state < 'active' and data ? 'removals' returning data->'removals' as removals`.execute(pg.db)
      expect((await runtime.drain(20)).drained).toBe(true)
      return due.rows
    }
    const owner = await page('ana')
    const reader = await page('ben')
    await note(1, 1)
    await until(() => expect([owner.values, reader.values, owner.notices, reader.notices]).toEqual([['note 1'], ['note 1'], ['1'], ['1']]))

    // No dispatch or client refresh between the removal and the very next commit.
    await sql`update rooms set readers = ${JSON.stringify([ana])} where id = 1`.execute(pg.db)
    await note(2, 1)
    await until(() => expect(reader.changes).toEqual(['', '1', '']))
    expect(reader.ends).toEqual(['revoked'])
    await note(3, 1)
    await note(4, 2)
    await until(() => expect([reader.values, reader.notices]).toEqual([['note 1', 'note 4'], ['1', '4']]))

    await sql`update rooms set readers = ${JSON.stringify([ana, ben])} where id = 1`.execute(pg.db)
    await until(() => expect(reader.joined).toContain('rooms/1'))
    await until(() => expect(reader.changes).toEqual(['', '1', '', '4', '']))
    // The old withdrawal is due after the reader was added back. The recheck must keep the new grant.
    expect(await advanceRechecks()).toEqual([{ removals: [{ kind: 'remove', channel: 'rooms/1', users: [ben] }] }])
    await note(5, 1)
    await until(() => expect([reader.values, reader.notices]).toEqual([['note 1', 'note 4', 'note 5'], ['1', '4', '5']]))

    // Even a team unrelated to this read ends its people's tokens as it moves to another organization, and so does its
    // members table. The session itself still works.
    await sql`update teams set workspace = 'default' where id = 1`.execute(pg.db)
    await until(() => expect(reader.ends).toEqual(['revoked', 'revoked']))
    await until(() => expect(reader.relay.joined('teams/1')).toBe(false))
    await until(() => expect(reader.changes.slice(-2)).toEqual(['5', '']))
    await sql`update roster set ended = now() where person = ${ben}`.execute(pg.db)
    await until(() => expect(reader.ends).toEqual(['revoked', 'revoked', 'revoked']))
    // A note added before the query is live again is part of its new read, and comes as no change of its own.
    await until(() => expect(reader.changes.slice(-3)).toEqual(['5', '', '']))
    await note(6, 1)
    await until(() => expect([reader.values.at(-1), reader.notices.at(-1), owner.notices.at(-1)]).toEqual(['note 6', '6', '6']))

    const held = await app.request(`${origin}/api/relay/ticket`, { method: 'POST', headers: { ...reader.headers, 'content-type': 'application/json' }, body: '{}' })
    const before = await app.request(`${origin}/api/v1/notes?estimate=false`, { headers: { ...reader.headers, prefer: 'live' } })
    const live = before.headers.get('protobase-live')
    expect(live).toBeTruthy()
    await sql`delete from member where user_id = ${ben} and organization_id = 'shop'`.execute(pg.db)
    await note(7, 1)
    await until(() => expect(reader.ends).toEqual(['revoked', 'revoked', 'revoked', 'revoked']))
    await until(() => expect(reader.relay.joined('rooms/2')).toBe(false))
    await until(() => expect(owner.notices.at(-1)).toBe('7'))
    // First use of a ticket from before the withdrawal. A channel can join until the recheck runs,
    // but even on that socket the old live token cannot follow row values.
    const delayed = createClient({ baseUrl: `${appUrl}/api/v1`, fetch: async () => held.clone() }).relay
    const frames: unknown[] = []
    const notices: unknown[] = []
    onTestFinished(delayed.follow({
      onLive: ({ event, payload }) => frames.push(event === 'phx_close' ? payload.reason : payload),
      onNotice: (notice) => notices.push(notice),
    }))
    await until(() => expect(delayed.joined('rooms/2')).toBe(true))
    await delayed.joinLive('live:notes', { live: live! })
    await until(() => expect(frames).toEqual(['revoked']))
    await note(8, 2)
    await until(() => expect(owner.notices).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']))
    await until(() => expect(owner.values).toEqual(['note 1', 'note 2', 'note 3', 'note 4', 'note 5', 'note 6', 'note 7', 'note 8']))
    await until(() => expect(notices).toEqual([{ kind: 'create', channel: 'rooms/2', resource: 'notes', key: '8' }]))
    const due = await advanceRechecks()
    expect(due).toContainEqual({ removals: expect.arrayContaining([
      { kind: 'remove', channel: 'rooms/1', users: [ben] }, { kind: 'remove', channel: 'rooms/2', users: [ben] },
    ]) })
    await until(() => expect(['rooms/1', 'rooms/2', 'teams/1'].map(delayed.joined)).toEqual([false, false, false]))
    await note(9, 2)
    await until(() => expect([owner.notices.at(-1), owner.values.at(-1)]).toEqual(['9', 'note 9']))
    expect(frames).toEqual(['revoked'])
    expect(notices).toHaveLength(1)
    expect(owner.ends).toEqual([])
    expect(reader.values).toEqual(['note 1', 'note 4', 'note 5', 'note 6'])
    expect(reader.notices).toEqual(['1', '4', '5', '6'])
  })

  it('gives a direct message’s tickets, notices and typing only to the listed people still in its organization', async ({ onTestFinished }) => {
    const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 50 })
    await createUser(auth, { email: 'cat@example.com', name: 'cat', password })
    await createUser(auth, { email: 'dan@example.com', name: 'dan', password })
    await createOrganization(auth, { id: 'other', name: 'Other', slug: 'other', owner: 'cat@example.com' })
    const { rows } = await sql<{ id: string }>`select id from "user" where name in ('cat', 'dan') order by name`.execute(pg.db)
    const [cat, dan] = rows.map((row) => row.id)
    for (const name of ['cat', 'dan']) await addMember(auth, { organization: 'shop', email: `${name}@example.com`, appRoles: ['reader'] })
    await sql`insert into directs values (1, 'shop', ${JSON.stringify([cat, dan])})`.execute(pg.db)
    const sign = async (name: string) => {
      const signedIn = await post('/api/auth/sign-in/email', '', { email: `${name}@example.com`, password })
      const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
      return async () => ((await (await app.request(`${origin}/api/auth/token`, { headers: { cookie, origin } })).json()) as { token: string }).token
    }
    const listed = async (token: string) => {
      const answer = await app.request(`${origin}/api/relay/ticket`, { method: 'POST', headers: { authorization: `Bearer ${token}`, origin, 'content-type': 'application/json' }, body: '{}' })
      expect(answer.status, await answer.clone().text()).toBe(200)
      return ((await answer.json()) as { channels: string[] }).channels
    }
    const page = async (name: string) => {
      const fresh = await sign(name)
      const token = await fresh()
      expect(await listed(token)).toContain('directs/1')
      const { relay } = createClient({ baseUrl: `${appUrl}/api/v1`, token: async () => token })
      const heard: string[] = []
      onTestFinished(relay.follow({
        onNotice: (notice) => { if (notice.resource === 'directs' && notice.kind === 'update') heard.push('notice') },
        onEvent: (event) => heard.push(event.event),
      }))
      await until(() => expect(relay.joined('directs/1')).toBe(true))
      return { relay, heard, fresh }
    }
    const leaver = await page('cat')
    const stayer = await page('dan')
    const typing = (from: typeof leaver) => from.relay.send('directs/1', 'typing', { typing: true, thread: null })
    const edit = (topic: string) => sql`update directs set topic = ${topic} where id = 1`.execute(pg.db)
    await edit('first')
    await until(() => expect([leaver.heard, stayer.heard]).toEqual([['notice'], ['notice']]))
    await typing(stayer)
    await typing(leaver)
    await until(() => expect([leaver.heard, stayer.heard]).toEqual([['notice', 'typing'], ['notice', 'typing']]))

    await sql`delete from member where user_id = ${cat} and organization_id = 'shop'`.execute(pg.db)
    await until(() => expect(leaver.relay.joined('directs/1')).toBe(false))
    expect((await sql`select people from directs where id = 1`.execute(pg.db)).rows).toEqual([{ people: [cat, dan] }])
    await expect(typing(leaver)).rejects.toThrow()
    await typing(stayer)
    await edit('second')
    await until(() => expect(stayer.heard).toEqual(['notice', 'typing', 'notice']))
    expect(leaver.heard).toEqual(['notice', 'typing'])
    // Tickets issued after the departure, to someone who still belongs elsewhere.
    expect(await listed(await leaver.fresh())).not.toContain('directs/1')
    expect(await listed(await stayer.fresh())).toContain('directs/1')
  })

  it('allows the same live read as an ordinary read for a global administrator outside the organization', async () => {
    const signedIn = await post('/api/auth/sign-in/email', '', { email: 'pat@example.com', password })
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    expect((await post('/api/auth/organization/switch', cookie, { organizationId: 'shop' })).status).toBe(200)
    const { token } = (await (await app.request(`${origin}/api/auth/token`, { headers: { cookie, origin } })).json()) as { token: string }
    const headers = { authorization: `Bearer ${token}`, origin }
    const url = `${origin}/api/v1/customers?estimate=false`
    const ordinary = await app.request(url, { headers })
    expect(ordinary.status).toBe(200)
    const live = await app.request(url, { headers: { ...headers, prefer: 'live' } })
    expect(live.status).toBe(200)
    expect(live.headers.get('protobase-live')).toBeTruthy()
    expect(await live.json()).toEqual(await ordinary.json())
  })

  it('revokes thousands of readers in one insert per removal statement and rolls back both writes with it', async () => {
    const rollback = new Error('roll back the batch')
    await expect(pg.db.transaction().execute(async (trx) => {
      await sql`insert into "user" (id, name, email, email_verified, role, banned, created_at, updated_at)
        select 'bulk-' || i, 'User ' || i, 'bulk' || i || '@example.com', true, 'user', false, now(), now() from generate_series(1, 2000) i`.execute(trx)
      await sql`insert into member (id, organization_id, user_id, role, created_at)
        select 'm' || i, 'shop', 'bulk-' || i, 'member', now() from generate_series(1, 2000) i`.execute(trx)
      // cmin identifies the inserting command within this transaction.
      const count = async () => (await sql`select count(*)::int as rows, count(distinct cmin::text)::int as commands
        from changes.revocations where sid like 'access:a1:%:bulk-%'`.execute(trx)).rows
      await sql`insert into rooms values (3, 'shop', null)`.execute(trx)
      // A topic edit must do no work on the member table, even on a shared room.
      const scans = async () => (await sql`select seq_scan, idx_scan from pg_stat_xact_user_tables where relid = 'member'::regclass`.execute(trx)).rows
      const before = await scans()
      await sql`update rooms set topic = 'Edited' where id = 3`.execute(trx)
      expect(await scans()).toEqual(before)
      await sql`update rooms set readers = jsonb_build_array(${ana}::text) where id = 3`.execute(trx)
      expect(await count()).toEqual([{ rows: 2000, commands: 1 }])
      // The auth trigger raises rev once for the organization join, once for the departure.
      // Taking a room private changes only live_rev.
      expect((await sql`select count(*)::int as total from token_revision where id like 'bulk-%' and live_rev = 1 and rev = 1`.execute(trx)).rows).toEqual([{ total: 2000 }])
      await sql`delete from member where user_id like 'bulk-%'`.execute(trx)
      expect(await count()).toEqual([{ rows: 4000, commands: 2 }])
      expect((await sql`select count(*)::int as total from token_revision where id like 'bulk-%' and live_rev = 2 and rev = 2`.execute(trx)).rows).toEqual([{ total: 2000 }])
      throw rollback
    })).rejects.toBe(rollback)
    expect((await sql`select from token_revision where id like 'bulk-%'`.execute(pg.db)).rows).toEqual([])
    expect((await sql`select from changes.revocations where sid like 'access:a1:%:bulk-%'`.execute(pg.db)).rows).toEqual([])
  })
})

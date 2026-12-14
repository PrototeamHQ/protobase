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
import { defineRoles, f, resource } from '@protobase/schema'
import { withAnonymous } from '../../packages/server/src/anonymous'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { createOrganization } from '../../packages/server/src/better-auth/organizations/host'
import { createUser } from '../../packages/server/src/better-auth/users'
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
  resource('customers').table('customers').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).live(),
  resource('orders').table('orders').fields({ id: f.integer().readOnly(), customer_id: f.relation('customers'), total: f.integer() }).primaryKey((r) => r.id).live(),
]
// The relay serves an app with a channel resource; the backend joins none.
const channels = { customers: {} }
const roles = defineRoles<'customers' | 'orders'>({ admin: ['customers.read', 'orders.read'] })
const tables = `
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

describe.skipIf(!(await logical()))('a personal access token following the change feed', () => {
  let pg: PostgresDatabase
  let dir: string
  let changes: ChildProcess
  let relay: ChildProcess
  let server: Server
  let runtime: JobsRuntime
  let app: ReturnType<typeof createAdmin>
  let appUrl: string
  const slot = `feed_${randomBytes(4).toString('hex')}`
  const errors: unknown[] = []

  const post = (route: string, cookie: string, body: unknown) =>
    app.request(`${origin}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify(body) })

  beforeAll(async () => {
    pg = await openPostgresDatabase('auth')
    const auth = createAuth({ database: { dialect: pg.dialect, type: 'postgres' }, baseURL: origin, secret: 'feed-test-secret-0123456789abcdefghij', mailer: false, organizations: { default: { id: 'default', name: 'Default', slug: 'default' } }, personalAccessTokens: { prefix: 'shop_' } })
    await auth.$context
    await createUser(auth, { email: 'ana@example.com', name: 'ana', password })
    await createOrganization(auth, { name: 'Shop', slug: 'shop', owner: 'ana@example.com' })
    const models = resources.map((entry) => entry.toModel())
    await pg.exec(jobsSchemaSql())
    await pg.exec(tables)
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
    await writeFile(path.join(dir, 'apps.json'), JSON.stringify({ changes: services, apps: [{ id: 'shop', api_keys: [keys.apiKey], ticket_keys: [keys.ticketKey], origins: [origin], changes: 'changes', limits: { connections: 100, channels_per_ticket: 200, request_bytes: 65536 } }] }))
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
})

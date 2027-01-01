import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { sql } from 'kysely'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { rotateLiveAccess } from '../../packages/cli/src/migration/rotate-live-access'
import { withAnonymous } from '../../packages/server/src/anonymous'
import { betterAuthAuthenticator } from '../../packages/server/src/better-auth/authenticator'
import { createAuth } from '../../packages/server/src/better-auth/create-auth'
import { createOrganization } from '../../packages/server/src/better-auth/organizations/host'
import { storeNames } from '../../packages/server/src/better-auth/store/store-names'
import { relayInput } from '../../packages/server/src/relay/relay-targets'
import { relayModule } from '../../packages/server/src/relay/relay-module'
import { latestModel, moduleDifference } from '../../packages/server/src/schema-modules/module-difference'
import { createUser } from '../../packages/server/src/better-auth/users'
import { captureSchemaSql } from '../../packages/server/src/changes/capture-schema-sql'
import { createAdmin } from '../../packages/server/src/create-admin'
import { startJobs, type JobsRuntime } from '../../packages/server/src/jobs/runtime'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { readLiveAccess } from '../../packages/server/src/live/access/read-live-access'
import { liveTokens } from '../../packages/server/src/live/token/live-tokens'
import { buildRegistry } from '../../packages/server/src/registry'
import { readLive } from '../../packages/server/src/rest/live/live-read'
import { liveTokenKey } from '../../packages/server/src/live/token/live-key'
import { liveAccessSchemaSql, relaySchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { npmWs } from '../../packages/server/tests/support/npm-ws'
import { changesBinary } from '../../test-support/changes-binary'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { realtimeBinary } from '../../test-support/realtime-binary'

// A release that changes the app's access rules ends the live lists read under the rules before, on the whole stack:
// real Postgres with logical replication, protobase-changes reading its WAL, and the relay. `migrate` records a new
// access id for the new config and revokes the old one, so a visitor's and a signed-in person's topics end, their
// tokens join no more, nor do those of the server still running the old config, and the new one's tokens follow the
// list under the new rules.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 })

const origin = 'http://localhost:5173'
const password = 'correct horse battery'
const keys = { apiKey: 'access-test-api-key-0123456789abcdef0', ticketKey: 'access-test-ticket-key-0123456789abcd' }
const resources = [resource('posts').table('posts').fields({ id: f.integer().readOnly(), title: f.text(), readers: f.json().optional() }).primaryKey((r) => r.id).live()]
const tables = 'create table posts (id integer generated always as identity primary key, title text not null, readers jsonb);'
const named = { posts: { members: { field: 'readers' } } }
// The rules before: everyone reads each post's title. After: only its id.
const before = defineRoles<'posts'>({ anonymous: [{ 'posts.read': ['id', 'title'] }], admin: [{ 'posts.read': ['id', 'title'] }] })
const after = defineRoles<'posts'>({ anonymous: [{ 'posts.read': ['id'] }], admin: [{ 'posts.read': ['id'] }] })
// The SHA-256 of each one's config module, as a bundle's manifest names it.
const configBefore = 'a'.repeat(64)
const configAfter = 'b'.repeat(64)

type Frame = [string | null, string | null, string, string, Record<string, unknown>]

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

describe.skipIf(!(await logical()))("a release that changes the app's access rules", () => {
  let pg: PostgresDatabase
  let migrations: postgres.Sql
  let dir: string
  let changes: ChildProcess
  let relay: ChildProcess
  let relayUrl: string
  let runtime: JobsRuntime
  let auth: ReturnType<typeof createAuth>
  const slot = `access_${randomBytes(4).toString('hex')}`
  const sockets: InstanceType<typeof npmWs.WebSocket>[] = []
  const errors: unknown[] = []

  // The app's server as it starts with `roles` from a bundle whose config module has the SHA-256 `config`, reading the
  // access id `migrate` recorded for it.
  const startApp = async (roles: typeof before, config: string, channels: typeof named | Record<string, never> = {}) => {
    const liveAccess = await readLiveAccess(pg.db, config)
    return createAdmin({
      resources,
      db: pg.db,
      authenticate: withAnonymous(betterAuthAuthenticator({ auth }), roles),
      auth,
      realtime: { relay: { url: relayUrl, socketUrl: `${relayUrl.replace(/^http/, 'ws')}/socket`, app: 'blog', ...keys, channels } },
      options: { roles, onUnhandledError: (error) => errors.push(error) },
      ...(liveAccess !== undefined && { liveAccess }),
    })
  }
  type App = Awaited<ReturnType<typeof startApp>>

  // A release's `migrate` of the config whose code has the SHA-256 `config`, and what it printed.
  const migrate = async (config: string) => {
    const printed: string[] = []
    await migrations.begin((tx) => rotateLiveAccess(tx, config, (text) => printed.push(text)))
    return printed.join('')
  }

  // A socket on the relay with `ticket`, and every frame it got.
  const connect = async (ticket: string) => {
    const socket = new npmWs.WebSocket(`${relayUrl.replace(/^http/, 'ws')}/socket/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`, { headers: { origin } })
    sockets.push(socket)
    const frames: Frame[] = []
    socket.on('message', (data) => frames.push(JSON.parse(String(data)) as Frame))
    await new Promise((resolve, reject) => (socket.once('open', resolve), socket.once('error', reject)))
    let ref = 0
    // Joins `topic` with `token`, answering the reply's status.
    const join = async (topic: string, token: string) => {
      const id = String(++ref)
      socket.send(JSON.stringify([id, id, topic, 'phx_join', { live: token }]))
      await vi.waitFor(() => expect(frames.some((frame) => frame[1] === id && frame[3] === 'phx_reply')).toBe(true), { timeout: 10_000, interval: 50 })
      return (frames.find((frame) => frame[1] === id && frame[3] === 'phx_reply')![4] as { status: string }).status
    }
    // The rows each change frame of `topic` brought, and the reasons it was closed.
    const rows = (topic: string) => frames.filter((frame) => frame[2] === topic && frame[3] === 'change').flatMap((frame) => (frame[4].changes as { new?: unknown }[]).map((change) => change.new))
    const closed = (topic: string) => frames.filter((frame) => frame[2] === topic && frame[3] === 'phx_close').map((frame) => frame[4].reason)
    return { join, rows, closed }
  }

  const signIn = async (app: App, email: string) => {
    const signedIn = await app.request(`${origin}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ email, password }) })
    expect(signedIn.status).toBe(200)
    return signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
  }

  const signedInCaller = async (app: App) => {
    // A session ticket queues a close at session expiry.
    runtime ??= await startJobs({ db: pg.db, jobs: app.jobs, work: false, onError: (error) => errors.push(error) })
    const cookie = await signIn(app, 'ana@example.com')
    const response = await app.request(`${origin}/api/auth/token`, { headers: { origin, cookie } })
    expect(response.status).toBe(200)
    return caller((await response.json() as { token: string }).token)
  }

  // The API authenticates a bearer token. A sign-in cookie alone would exercise the visitor path.
  const caller = (token?: string) => {
    const headers = { origin, ...(token && { authorization: `Bearer ${token}` }) }
    return {
      ticket: async (app: App) => {
        const answer = await app.request(`${origin}/api/relay/ticket`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' })
        expect(answer.status).toBe(200)
        return ((await answer.json()) as { ticket: string }).ticket
      },
      // The live token a read of the list gives, or null.
      read: async (app: App) => {
        const answer = await app.request(`${origin}/api/v1/posts`, { headers: { ...headers, prefer: 'live' } })
        expect(answer.status).toBe(200)
        return answer.headers.get('protobase-live')
      },
    }
  }

  beforeAll(async () => {
    pg = await openPostgresDatabase('auth')
    auth = createAuth({ database: { dialect: pg.dialect, type: 'postgres' }, baseURL: origin, secret: 'access-test-secret-0123456789abcdefghij', mailer: false, personalAccessTokens: { prefix: 'blog_' }, organizations: { default: { id: 'default', name: 'Default', slug: 'default' } } })
    await auth.$context
    await createUser(auth, { email: 'ana@example.com', name: 'ana', password })
    await createOrganization(auth, { name: 'Blog', slug: 'blog', owner: 'ana@example.com' })
    const models = resources.map((entry) => entry.toModel())
    await pg.exec(jobsSchemaSql())
    await pg.exec(tables)
    await pg.exec(captureSchemaSql(models))
    await pg.exec(relaySchemaSql(auth, {}, models))
    await pg.exec(liveAccessSchemaSql())
    await pg.exec('create publication protobase_changes for all tables')
    migrations = postgres(pg.url, { max: 1, onnotice: () => {} })

    dir = await mkdtemp(path.join(tmpdir(), 'live-access-change-'))
    await writeFile(path.join(dir, 'live.key'), Buffer.from(await liveTokenKey(keys.ticketKey)).toString('base64url'))
    await writeFile(path.join(dir, 'relay.key'), randomBytes(32).toString('base64url'))
    const changesPort = await freePort()
    const config = { listen: `127.0.0.1:${changesPort}`, apps: [{ name: 'blog', database_url: pg.url, slot, publication: 'protobase_changes', tail_transactions: 1000, issuer: 'blog', key_files: [path.join(dir, 'live.key')], relay_key_files: [path.join(dir, 'relay.key')] }] }
    await writeFile(path.join(dir, 'changes.json'), JSON.stringify(config))
    const binary = await changesBinary()
    await promisify(execFile)(binary, ['--config', path.join(dir, 'changes.json'), '--migrate'])
    changes = spawn(binary, ['--config', path.join(dir, 'changes.json')], { stdio: 'ignore' })
    const made = async () => (await sql<{ made: boolean }>`select confirmed_flush_lsn is not null as made from pg_replication_slots where slot_name = ${slot} and database = current_database()`.execute(pg.db)).rows[0]?.made
    await vi.waitFor(async () => expect(await made()).toBe(true), { timeout: 90_000, interval: 200 })

    const relayPort = await freePort()
    relayUrl = `http://127.0.0.1:${relayPort}`
    const services = [{ id: 'changes', url: `ws://127.0.0.1:${changesPort}/relay`, key_file: path.join(dir, 'relay.key') }]
    await writeFile(path.join(dir, 'apps.json'), JSON.stringify({ changes: services, apps: [{ id: 'blog', api_keys: [keys.apiKey], ticket_keys: [keys.ticketKey], origins: [origin], changes: 'changes', limits: { connections: 100, channels_per_ticket: 200, request_bytes: 65536 } }] }))
    relay = spawn(await realtimeBinary(), [], { env: { PROTOBASE_REALTIME_APPS_FILE: path.join(dir, 'apps.json'), PROTOBASE_REALTIME_ADDR: `127.0.0.1:${relayPort}` }, stdio: 'ignore' })
    await vi.waitFor(async () => expect((await fetch(`${relayUrl}/apps/blog/sessions/close`, { method: 'POST' }).catch(() => undefined))?.status).toBe(401), { timeout: 10_000, interval: 100 })
  })

  afterAll(async () => {
    await runtime?.stop()
    for (const socket of sockets) socket.close()
    relay?.kill()
    if (changes && changes.exitCode === null && changes.signalCode === null) {
      const exited = new Promise((resolve) => changes.once('exit', resolve))
      changes.kill()
      await exited
    }
    await migrations?.end()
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

  it("ends a visitor's and a person's live list read under the rules before, which the new rules then follow", async () => {
    // The first migrate records the first id, and one of the same config changes nothing.
    expect(await migrate(configBefore)).toBe('')
    const first = await readLiveAccess(pg.db)
    expect(first).toBeDefined()
    expect(await migrate(configBefore)).toBe('')
    expect(await readLiveAccess(pg.db)).toBe(first)

    const old = await startApp(before, configBefore)
    const visitor = caller()
    const person = await signedInCaller(old)
    const visitorSocket = await connect(await visitor.ticket(old))
    const personSocket = await connect(await person.ticket(old))
    const visitorToken = (await visitor.read(old))!
    const personToken = (await person.read(old))!
    expect(await visitorSocket.join('live:posts', visitorToken)).toBe('ok')
    expect(await personSocket.join('live:posts', personToken)).toBe('ok')
    await sql`insert into posts (title) values ('Hello')`.execute(pg.db)
    await vi.waitFor(() => expect([visitorSocket.rows('live:posts'), personSocket.rows('live:posts')]).toEqual([[{ id: '1', title: 'Hello' }], [{ id: '1', title: 'Hello' }]]), { timeout: 20_000, interval: 100 })

    // A release with another config: its migrate revokes the id the tokens carry, and records a new one.
    expect(await migrate(configAfter)).toBe('ended the live tokens given under the config before\n')
    expect(await readLiveAccess(pg.db)).not.toBe(first)
    await vi.waitFor(() => expect([visitorSocket.closed('live:posts'), personSocket.closed('live:posts')]).toEqual([['revoked'], ['revoked']]), { timeout: 20_000, interval: 100 })

    // Their tokens join no more, nor do those the server still on the old config gives.
    expect(await visitorSocket.join('live:again', visitorToken)).toBe('ok')
    expect(await personSocket.join('live:again', personToken)).toBe('ok')
    expect(await visitorSocket.join('live:old', (await visitor.read(old))!)).toBe('ok')
    expect(await personSocket.join('live:old', (await person.read(old))!)).toBe('ok')
    const ended = (socket: Awaited<ReturnType<typeof connect>>) => [socket.closed('live:again'), socket.closed('live:old')]
    await vi.waitFor(() => expect([ended(visitorSocket), ended(personSocket)]).toEqual([[['revoked'], ['revoked']], [['revoked'], ['revoked']]]), { timeout: 20_000, interval: 100 })

    // A server of the old config that starts again reads no id, as the one there is the new config's, and gives no token.
    const restarted = await startApp(before, configBefore)
    expect([await visitor.read(restarted), await person.read(restarted)]).toEqual([null, null])

    // The new config's server gives tokens of the new rules, which follow the list.
    const current = await startApp(after, configAfter)
    expect(await visitorSocket.join('live:new', (await visitor.read(current))!)).toBe('ok')
    expect(await personSocket.join('live:new', (await person.read(current))!)).toBe('ok')
    await sql`insert into posts (title) values ('World')`.execute(pg.db)
    await vi.waitFor(() => expect([visitorSocket.rows('live:new'), personSocket.rows('live:new')]).toEqual([[{ id: '2' }], [{ id: '2' }]]), { timeout: 20_000, interval: 100 })
  })

  it('ends a session and a nonexpiring personal access token’s live reads when the last members declaration goes', async () => {
    const input = (channels: typeof named | Record<string, never>) => relayInput(channels, resources.map((entry) => entry.toModel()), storeNames(auth))
    const change = (from: typeof named | Record<string, never>, to: typeof named | Record<string, never>) =>
      moduleDifference(relayModule, input(to), latestModel(relayModule, input(from))).sql!
    await pg.exec(change({}, named))
    await migrate(configBefore)
    const old = await startApp(before, configBefore, named)
    const session = await signedInCaller(old)
    const api = await createUser(auth, { email: 'sync@example.com', name: 'Sync', password, role: 'admin' })
    await createOrganization(auth, { name: 'Sync', slug: 'sync', owner: 'sync@example.com' })
    const cookie = await signIn(old, 'sync@example.com')
    const created = await old.request(`${origin}/api/auth/account/personal-access-tokens/create`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify({ name: 'Reader' }),
    })
    expect(created.status).toBe(200)
    const { token, personalAccessToken } = await created.json() as { token: string; personalAccessToken: { expiresAt?: string } }
    expect(personalAccessToken.expiresAt).toBeUndefined()
    // Only the personal access token can identify this holder at rotation, at a nonzero live revision.
    await sql`delete from session where user_id = ${api.id}`.execute(pg.db)
    await sql`insert into posts (title, readers) values ('Private', jsonb_build_array(${api.id}::text))`.execute(pg.db)
    await sql`update posts set readers = '[]' where readers is not null`.execute(pg.db)
    // Only the app can read the live grant. The caller still reads the resource under its own row policy.
    await pg.exec(`
      do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
      grant select (id, title) on posts to authenticated;
      alter table posts enable row level security;
      create policy private_post on posts for select to authenticated using (title = 'Private');
    `)
    const access = await readLiveAccess(pg.db, configBefore)
    const { rows: [signedIn] } = await sql<{ id: string; user_id: string; expires_at: Date }>`select id, user_id, expires_at from session order by expires_at desc limit 1`.execute(pg.db)
    const tokens = liveTokens({ app: 'blog', ticketKey: keys.ticketKey, access, members: auth.names,
      sessionEnd: async (id) => id === signedIn!.id ? signedIn!.expires_at : undefined, keyTypesOf: () => ['integer'] })
    const rest = await readLive({ db: pg.db, statementTimeoutMs: 5000, liveTokens: tokens },
      { role: 'authenticated', claims: { sub: signedIn!.user_id, session_id: signedIn!.id } }, buildRegistry(resources).find('posts')!, [],
      async (trx) => (await sql`select current_user as reader, title from posts`.execute(trx)).rows)
    expect(rest.headers).toHaveProperty('Protobase-Live', expect.any(String))
    expect(rest.rows).toEqual([{ reader: 'authenticated', title: 'Private' }])

    const readers = await Promise.all([session, caller(token)].map(async (who) => {
      const socket = await connect(await who.ticket(old))
      const live = (await who.read(old))!
      expect(await socket.join('live:posts', live)).toBe('ok')
      return { who, socket, live }
    }))
    await sql`insert into posts (title) values ('Before')`.execute(pg.db)
    const until = (check: () => void) => vi.waitFor(check, { timeout: 20_000, interval: 100 })
    for (const { socket } of readers) await until(() => expect(socket.rows('live:posts')).toEqual([{ id: expect.any(String), title: 'Before' }]))

    await migrations.begin(async (tx) => {
      await tx.unsafe(change(named, {}))
      await rotateLiveAccess(tx, configAfter, () => {})
    })
    const current = await startApp(after, configAfter)
    for (const { socket, who, live } of readers) {
      await until(() => expect(socket.closed('live:posts')).toEqual(['revoked']))
      expect(await who.read(old)).toBeNull()
      expect(await socket.join('live:again', live)).toBe('ok')
      await until(() => expect(socket.closed('live:again')).toEqual(['revoked']))
      expect(await socket.join('live:new', (await who.read(current))!)).toBe('ok')
    }
    const { rows } = await sql<{ id: string }>`insert into posts (title) values ('After') returning id::text`.execute(pg.db)
    for (const { socket } of readers) {
      await until(() => expect(socket.rows('live:new')).toEqual(rows))
      expect(socket.rows('live:posts')).toHaveLength(1)
      expect(socket.rows('live:again')).toEqual([])
    }

    // That was the last rotation to need the members' holders. A later release can rename their table.
    await migrations.begin(async (tx) => {
      await tx.unsafe('alter table personal_access_token rename to access_token')
      await rotateLiveAccess(tx, 'c'.repeat(64), () => {})
      await tx.unsafe('alter table access_token rename to personal_access_token')
    })
    for (const { socket } of readers) await until(() => expect(socket.closed('live:new')).toEqual(['revoked']))
  })
})

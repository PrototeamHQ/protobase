import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { withAnonymous } from '../../packages/server/src/anonymous'
import { captureSchemaSql } from '../../packages/server/src/changes/capture-schema-sql'
import { createAdmin } from '../../packages/server/src/create-admin'
import { jobsSchemaSql } from '../../packages/server/src/jobs/jobs-module'
import { liveTokenKey } from '../../packages/server/src/live/token/live-key'
import { sealLiveToken } from '../../packages/server/src/live/token/live-token'
import { MissingCredentials } from '../../packages/server/src/problem'
import { signTicket } from '../../packages/server/src/relay/ticket'
import { liveAccessSchemaSql } from '../../packages/server/src/schema-modules/feature-schemas-sql'
import { npmWs } from '../../packages/server/tests/support/npm-ws'
import { changesBinary } from '../../test-support/changes-binary'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import { realtimeBinary } from '../../test-support/realtime-binary'

// An app without sign-in, whose visitors read a live list, on the whole stack: real Postgres with logical replication,
// protobase-changes reading its WAL, and the relay. A visitor's read gives a live token, their ticket an anonymous
// socket, and the list's live topic there hears each new row. A visitor's token joins no person's socket, and a
// person's token no visitor's.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 })

const origin = 'http://localhost:5173'
const keys = { apiKey: 'visitor-test-api-key-0123456789abcdef', ticketKey: 'visitor-test-ticket-key-0123456789abcd' }
const resources = [resource('posts').table('posts').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id).live()]
const roles = defineRoles<'posts'>({ anonymous: [{ 'posts.read': ['id', 'title'] }] })
const tables = 'create table posts (id integer generated always as identity primary key, title text not null);'

// The app has no sign-in: a request is a visitor's, or refused.
const noSignIn = withAnonymous(async () => {
  throw new MissingCredentials('The app has no sign-in')
}, roles)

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
  if (!(await postgresTemplateReady('empty'))) return false
  const probe = await openPostgresDatabase('empty')
  const { rows } = await sql<{ wal_level: string }>`show wal_level`.execute(probe.db)
  await probe.close()
  if (rows[0]!.wal_level === 'logical') return true
  if (process.env.CI) throw new Error('The test Postgres runs at wal_level replica: CI must restart it with wal_level = logical')
  return false
}

describe.skipIf(!(await logical()))('a visitor of an app without sign-in following a live list over the relay', () => {
  let pg: PostgresDatabase
  let dir: string
  let changes: ChildProcess
  let relay: ChildProcess
  let relayUrl: string
  let app: ReturnType<typeof createAdmin>
  const slot = `visitor_${randomBytes(4).toString('hex')}`
  const sockets: InstanceType<typeof npmWs.WebSocket>[] = []
  const errors: unknown[] = []

  // A socket on the relay with `ticket`, and every frame it got.
  const connect = async (ticket: string) => {
    const socket = new npmWs.WebSocket(`${relayUrl.replace(/^http/, 'ws')}/socket/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`, { headers: { origin } })
    sockets.push(socket)
    const frames: Frame[] = []
    socket.on('message', (data) => frames.push(JSON.parse(String(data)) as Frame))
    await new Promise((resolve, reject) => (socket.once('open', resolve), socket.once('error', reject)))
    let ref = 0
    // Joins the live topic with `token`, answering the reply's status and its reason.
    const join = async (topic: string, token: string) => {
      const id = String(++ref)
      socket.send(JSON.stringify([id, id, topic, 'phx_join', { live: token }]))
      await vi.waitFor(() => expect(frames.some((frame) => frame[1] === id && frame[3] === 'phx_reply')).toBe(true), { timeout: 10_000, interval: 50 })
      const reply = frames.find((frame) => frame[1] === id && frame[3] === 'phx_reply')![4] as { status: string; response: { reason?: string } }
      return { status: reply.status, reason: reply.response.reason }
    }
    return { frames, join }
  }

  // A visitor's ticket from the app.
  const visitorTicket = async () => {
    const answer = await app.request(`${origin}/api/relay/ticket`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}' })
    expect(answer.status).toBe(200)
    return (await answer.json()) as { ticket: string; channels: string[] }
  }

  // A visitor's read of the list with `Prefer: live`, and the live token it gives.
  const liveRead = async () => {
    const read = await app.request(`${origin}/api/v1/posts`, { headers: { prefer: 'live', origin } })
    expect(read.status).toBe(200)
    const token = read.headers.get('protobase-live')
    expect(token).toBeTruthy()
    return token!
  }

  beforeAll(async () => {
    pg = await openPostgresDatabase('empty')
    const models = resources.map((entry) => entry.toModel())
    await pg.exec(jobsSchemaSql())
    await pg.exec(tables)
    await pg.exec(captureSchemaSql(models))
    // The access id the live tokens carry, which a release's migrate records.
    await pg.exec(liveAccessSchemaSql())
    await pg.exec("insert into relay.live_access (id, config) values ('a1', '')")
    await pg.exec('create publication protobase_changes for all tables')

    // The changes service opens the app's live tokens with the key the app seals them with, derived from the relay's
    // ticket key, and the relay connects to it with a key of their own.
    dir = await mkdtemp(path.join(tmpdir(), 'visitor-live-list-'))
    await writeFile(path.join(dir, 'live.key'), Buffer.from(await liveTokenKey(keys.ticketKey)).toString('base64url'))
    await writeFile(path.join(dir, 'relay.key'), randomBytes(32).toString('base64url'))
    const changesPort = await freePort()
    const config = { listen: `127.0.0.1:${changesPort}`, apps: [{ name: 'blog', database_url: pg.url, slot, publication: 'protobase_changes', tail_transactions: 1000, issuer: 'blog', key_files: [path.join(dir, 'live.key')], relay_key_files: [path.join(dir, 'relay.key')] }] }
    await writeFile(path.join(dir, 'changes.json'), JSON.stringify(config))
    const binary = await changesBinary()
    // Its revocations table, without which the app seals no live token.
    await promisify(execFile)(binary, ['--config', path.join(dir, 'changes.json'), '--migrate'])
    changes = spawn(binary, ['--config', path.join(dir, 'changes.json')], { stdio: 'ignore' })
    // Its stream starts once its slot is made, which waits for every transaction open on the server, other tests' too,
    // and has no confirmed position until then: until then it registers no live query.
    const made = async () => (await sql<{ made: boolean }>`select confirmed_flush_lsn is not null as made from pg_replication_slots where slot_name = ${slot} and database = current_database()`.execute(pg.db)).rows[0]?.made
    await vi.waitFor(async () => expect(await made()).toBe(true), { timeout: 90_000, interval: 200 })

    const relayPort = await freePort()
    relayUrl = `http://127.0.0.1:${relayPort}`
    const services = [{ id: 'changes', url: `ws://127.0.0.1:${changesPort}/relay`, key_file: path.join(dir, 'relay.key') }]
    await writeFile(path.join(dir, 'apps.json'), JSON.stringify({ changes: services, apps: [{ id: 'blog', api_keys: [keys.apiKey], ticket_keys: [keys.ticketKey], origins: [origin], changes: 'changes', limits: { connections: 100, channels_per_ticket: 200, request_bytes: 65536 } }] }))
    relay = spawn(await realtimeBinary(), [], { env: { PROTOBASE_REALTIME_APPS_FILE: path.join(dir, 'apps.json'), PROTOBASE_REALTIME_ADDR: `127.0.0.1:${relayPort}` }, stdio: 'ignore' })
    await vi.waitFor(async () => expect((await fetch(`${relayUrl}/apps/blog/sessions/close`, { method: 'POST' }).catch(() => undefined))?.status).toBe(401), { timeout: 10_000, interval: 100 })

    // No `auth` and no channels: the relay serves the visitors' live queries.
    app = createAdmin({
      resources,
      db: pg.db,
      authenticate: noSignIn,
      realtime: { relay: { url: relayUrl, socketUrl: `${relayUrl.replace(/^http/, 'ws')}/socket`, app: 'blog', ...keys } },
      options: { roles, onUnhandledError: (error) => errors.push(error) },
      liveAccess: 'a1',
    })
  })

  afterAll(async () => {
    for (const socket of sockets) socket.close()
    relay?.kill()
    if (changes && changes.exitCode === null && changes.signalCode === null) {
      const exited = new Promise((resolve) => changes.once('exit', resolve))
      changes.kill()
      await exited
    }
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

  it("hears each new row of the visitor's live list on their anonymous socket", async () => {
    const { ticket, channels } = await visitorTicket()
    expect(channels).toEqual([])
    const visitor = await connect(ticket)
    expect(await visitor.join('live:posts', await liveRead())).toEqual({ status: 'ok', reason: undefined })

    await sql`insert into posts (title) values ('Hello')`.execute(pg.db)
    const changed = () => visitor.frames.filter((frame) => frame[2] === 'live:posts' && frame[3] === 'change').flatMap((frame) => frame[4].changes as { operation: string; key: unknown; new?: unknown }[])
    await vi.waitFor(() => expect(changed()).toEqual([expect.objectContaining({ operation: 'insert', key: { id: '1' }, new: { id: '1', title: 'Hello' } })]), { timeout: 20_000, interval: 100 })
  })

  it("refuses a visitor's token on a person's socket, and a person's token on a visitor's", async () => {
    const options = { app: 'blog', ticketKey: keys.ticketKey }
    const person = await connect((await signTicket(options, { user: 'u1', session: 's1' }, [])).ticket)
    expect(await person.join('live:posts', await liveRead())).toEqual({ status: 'error', reason: 'invalid_live_token' })

    const { rows } = await sql<{ snapshot: string }>`select pg_current_snapshot()::text as snapshot`.execute(pg.db)
    const read = { subs: [{ resource: 'posts' }], fields: ['id', 'title'], snapshot: rows[0]!.snapshot, access: 'a1' }
    const personToken = await sealLiveToken(await liveTokenKey(keys.ticketKey), 'blog', read, { user: 'u1', session: 's1', expiresAt: new Date(Date.now() + 60_000) })
    const visitor = await connect((await visitorTicket()).ticket)
    expect(await visitor.join('live:posts', personToken!)).toEqual({ status: 'error', reason: 'invalid_live_token' })
    // The person's own token joins on their own socket.
    expect(await person.join('live:own', personToken!)).toEqual({ status: 'ok', reason: undefined })
  })
})

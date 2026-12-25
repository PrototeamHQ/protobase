import { spawn, type ChildProcess } from 'node:child_process'
import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { sql } from 'kysely'
import config from './app/protobase.config'
import { captureSchemaSql, createUser, jobsSchemaSql, neededModules, notificationsSchemaSql, relaySchemaSql, statusSchemaSql } from '@protobase/server'
import { createAuth, storeNames } from '@protobase/server/internal'
import { run } from '../../packages/cli/tests/support/auth-project'
import { recordModules } from '../../packages/cli/tests/support/recorded-modules'
import { npmWs } from '../../packages/server/tests/support/npm-ws'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../test-support/postgres-database'
import * as resources from './app/config'

// protobase dev with `realtime.relay` and no url, on a clone of the auth template: it starts the Protobase Realtime
// release it downloads, a signed-in member takes a ticket, joins their conversation over the relay's socket and hears
// the change notice of a message they write.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 })

const root = path.resolve(__dirname, '../..')
const bin = path.join(root, 'packages/cli/bin/protobase-source.mjs')
const secret = 'dev-relay-test-secret-dev-relay-test-secret'
const password = 'correct horse battery'
const channels = config.realtime!.relay!.channels!
const tables = `
create table conversations (id integer generated always as identity primary key, title text not null);
create table conversation_members (id integer generated always as identity primary key, conversation_id integer not null references conversations, user_id text not null);
create index on conversation_members (conversation_id);
create index on conversation_members (user_id);
create table messages (id integer generated always as identity primary key, conversation_id integer not null references conversations, body text not null);
create index on messages (conversation_id);
create table rooms (id integer generated always as identity primary key, member_ids jsonb);
create index on rooms (id) where member_ids is null;
create table posts (id integer generated always as identity primary key, room_id integer not null references rooms, body text not null);
create index on posts (room_id);
create table presences (user_id text primary key, status text not null, since timestamptz not null);
`

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

// Resolves with whether protobase dev is ready, or exited because another socket held its port.
const readyOrPortTaken = (dev: ChildProcess) =>
  new Promise<'ready' | 'port taken'>((resolve, reject) => {
    let output = ''
    const collect = (chunk: Buffer) => {
      output += chunk
      if (output.includes('protobase dev ready')) resolve('ready')
    }
    dev.stdout?.on('data', collect)
    dev.stderr?.on('data', collect)
    // `close`, not `exit`: the output is whole only once its streams close
    dev.once('close', (code) => {
      if (/Port \d+ is in use by another server/.test(output)) resolve('port taken')
      else reject(new Error(`protobase dev exited with ${code}:\n${output}`))
    })
  })

// Starts protobase dev on a port `freePort` found, and on another one when a socket took that port between `freePort`
// releasing it and dev binding it, as any client socket of a parallel test may. `started` gets each process as it starts,
// so a start that never gets ready is stopped too.
const devOnFreePort = async (projectDir: string, env: Record<string, string>, started: (dev: ChildProcess) => void) => {
  for (let tries = 0; tries < 5; tries++) {
    const port = await freePort()
    const dev = spawn(process.execPath, [bin, 'dev', '--port', String(port), '--cache-dir', path.join(projectDir, '.vite-cache')], {
      cwd: projectDir,
      env: { ...process.env, ...env },
    })
    started(dev)
    if ((await readyOrPortTaken(dev)) === 'ready') return port
  }
  throw new Error('protobase dev found its port taken 5 times in a row')
}

describe.skipIf(!(await postgresTemplateReady('auth')))('protobase dev with a relay of its own', () => {
  let database: PostgresDatabase
  let projectDir: string
  let dev: ChildProcess
  let base: string
  let user: string
  let third: string

  beforeAll(async () => {
    database = await openPostgresDatabase('auth')
    // The app has organizations off, so its store holds none, as one where they were never on: the template's default
    // organization would pin it to one (`pinnedOrganization`).
    await database.exec('delete from organization')
    const auth = createAuth({ database: { dialect: database.dialect, type: 'postgres', schemaName: 'public' }, baseURL: 'http://localhost', secret, roles: ['admin', 'customer'], people: ['admin'], mailer: false })
    user = String((await createUser(auth, { email: 'dev@example.com', name: 'dev', password, role: 'admin' })).id)
    const second = String((await createUser(auth, { email: 'second@example.com', name: 'Second', password, role: 'admin' })).id)
    third = String((await createUser(auth, { email: 'third@example.com', name: 'Third', password, role: 'admin' })).id)
    await createUser(auth, { email: 'customer@example.com', name: 'Customer', password, role: 'customer' })
    const models = Object.values(resources).map((entry) => entry.toModel())
    await database.exec(jobsSchemaSql())
    await database.exec(tables)
    await database.exec(captureSchemaSql(models))
    await database.exec(relaySchemaSql(auth, channels, models))
    await database.exec(statusSchemaSql({}, auth))
    await database.exec(notificationsSchemaSql({}, auth))
    await database.exec(`insert into conversations (title) values ('general'); insert into conversation_members (conversation_id, user_id) values (1, '${user}');`)

    await sql`insert into rooms (member_ids) values (null), (${JSON.stringify([user, second])}::jsonb), (${JSON.stringify([user])}::jsonb)`.execute(database.db)
    // A copy of the app, since protobase dev writes its snapshot and state into the project.
    projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-dev-relay-'))
    await cp(path.join(__dirname, 'app'), projectDir, { recursive: true })
    // The app's own `protobase migration baseline` records the template's store in the record of migrations, which dev reads.
    const env = { DATABASE_URL: database.url, PROTOBASE_SECRET: secret }
    const recorded = await run([bin, 'migration', 'baseline'], projectDir, env)
    if (recorded.status !== 0) throw new Error(`protobase migration baseline failed:\n${recorded.stderr}`)
    const migrations = path.join(projectDir, 'db/migrations')
    for (const file of await readdir(migrations)) await database.exec(await readFile(path.join(migrations, file), 'utf8'))
    // The jobs schema, change capture and relay made above, as a migration of the app would record them, with the
    // store's names its config's auth gives.
    await recordModules(database.db, neededModules({ models, views: [], jobs: [], signIn: true, authStore: storeNames(auth), status: {}, notifications: {}, realtime: config.realtime }))
    const port = await devOnFreePort(projectDir, env, (started) => (dev = started))
    base = `http://localhost:${port}`
  })

  afterAll(async () => {
    if (dev && dev.exitCode === null) {
      const exited = new Promise((resolve) => dev.once('exit', resolve))
      dev.kill('SIGTERM')
      await exited
    }
    if (projectDir) await rm(projectDir, { recursive: true, force: true })
    await database?.close()
  })

  const signIn = async (email: string) => {
    const headers = { 'content-type': 'application/json', origin: base }
    const signedIn = await fetch(`${base}/api/auth/sign-in/email`, { method: 'POST', headers, body: JSON.stringify({ email, password }) })
    expect(signedIn.status).toBe(200)
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    const { token } = (await (await fetch(`${base}/api/auth/token`, { headers: { origin: base, cookie } })).json()) as { token: string }
    return { ...headers, cookie, authorization: `Bearer ${token}` }
  }

  // The stories use the same signed-in users across tests without spending fresh sign-ins at the same address.
  const sessions = new Map<string, ReturnType<typeof signIn>>()
  const signedInAs = (email: string) => {
    const current = sessions.get(email)
    if (current) return current
    const signedIn = signIn(email)
    sessions.set(email, signedIn)
    return signedIn
  }

  const connect = async (signedHeaders: Awaited<ReturnType<typeof signIn>>) => {
    const answer = await fetch(`${base}/api/relay/ticket`, { method: 'POST', headers: signedHeaders, body: '{}' })
    expect(answer.status).toBe(200)
    const { ticket, url } = (await answer.json()) as { ticket: string; url: string }
    expect(url).toBe('/api/realtime/socket')

    const socket = new npmWs.WebSocket(`${base.replace(/^http/, 'ws')}${url}/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`, { headers: { origin: base } })
    onTestFinished(() => socket.close())
    const frames: [string | null, string | null, string, string, Record<string, unknown>][] = []
    socket.on('message', (data) => frames.push(JSON.parse(String(data))))
    await new Promise((resolve, reject) => (socket.once('open', resolve), socket.once('error', reject)))
    return { socket, frames }
  }

  it("delivers the change notice of a member's message to their socket on the relay", async () => {
    const signedHeaders = await signedInAs('dev@example.com')
    const { socket, frames } = await connect(signedHeaders)
    socket.send(JSON.stringify(['1', '1', 'conversations/1', 'phx_join', {}]))
    await vi.waitFor(() => expect(frames.find((frame) => frame[1] === '1')?.[4]).toMatchObject({ status: 'ok' }))

    const written = await fetch(`${base}/api/v1/messages`, { method: 'POST', headers: signedHeaders, body: JSON.stringify({ conversation_id: 1, body: 'hi' }) })
    expect(written.status).toBe(201)
    const { id } = (await written.json()) as { id: number }
    await vi.waitFor(() => expect(frames.filter((frame) => frame[3] === 'change').map((frame) => frame[4])).toContainEqual(expect.objectContaining({ resource: 'messages', key: String(id), channel: 'conversations/1' })), { timeout: 20_000, interval: 200 })
    socket.close()
  })

  it('keeps staff chat and presence from a customer while delivering the customer’s own notification', async () => {
    const staffHeaders = await signedInAs('dev@example.com')
    const customerHeaders = await signedInAs('customer@example.com')
    const staff = await connect(staffHeaders)
    const customer = await connect(customerHeaders)
    const directory = await fetch(`${base}/api/auth/organization/people`, { headers: customerHeaders })
    expect(directory.status).toBe(403)

    const canJoin = async ({ socket, frames }: Awaited<ReturnType<typeof connect>>, channel: string, ref: string, status: 'ok' | 'error') => {
      socket.send(JSON.stringify([ref, ref, channel, 'phx_join', {}]))
      await vi.waitFor(() => expect(frames.find((frame) => frame[1] === ref)?.[4]).toMatchObject({ status }))
    }
    await canJoin(staff, 'rooms/1', '1', 'ok')
    await canJoin(customer, 'rooms/1', '1', 'error')
    await canJoin(customer, 'people/chat', '2', 'error')
    await vi.waitFor(async () => {
      const { rows } = await sql<{ status: string }>`select status from presences where user_id = ${user}`.execute(database.db)
      expect(rows[0]?.status).toBe('online')
    }, { timeout: 15_000, interval: 100 })
    const privatePresence = await fetch(`${base}/api/v1/presences`, { headers: customerHeaders })
    expect([403, 404]).toContain(privatePresence.status)

    const status = await fetch(`${base}/api/status`, { method: 'PUT', headers: staffHeaders, body: JSON.stringify({ availability: 'busy', text: 'Working', clearsAt: null }) })
    expect(status.status).toBe(200)
    const statuses = await fetch(`${base}/api/status/people?${new URLSearchParams({ id: user })}`, { headers: customerHeaders })
    expect(statuses.status).toBe(200)
    expect(await statuses.json()).toEqual({ statuses: [] })

    const notify = await fetch(`${base}/api/functions/notify`, { method: 'POST', headers: customerHeaders, body: '{}' })
    expect(notify.status).toBe(204)
    await vi.waitFor(async () => {
      const history = await fetch(`${base}/api/notifications/history`, { headers: customerHeaders })
      expect(history.status).toBe(200)
      expect(await history.text()).toContain('Your order is ready')
    }, { timeout: 15_000, interval: 100 })
    expect(customer.frames.some(([, , , event]) => event === 'presence_changed')).toBe(false)
  })

  it('delivers app-wide and direct messages, keeps private rooms private and withdraws a banned socket', async () => {
    const firstHeaders = await signedInAs('dev@example.com')
    const secondHeaders = await signedInAs('second@example.com')
    const thirdHeaders = await signedInAs('third@example.com')
    const first = await connect(firstHeaders)
    const second = await connect(secondHeaders)
    const thirdSocket = await connect(thirdHeaders)

    const result = await fetch(`${base}/api/auth/organization/people?q=second`, { headers: firstHeaders })
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ people: [expect.objectContaining({ name: 'Second' })] })
    const status = await fetch(`${base}/api/status`, { method: 'PUT', headers: thirdHeaders, body: JSON.stringify({ availability: 'busy', text: 'Working', clearsAt: null }) })
    expect(status.status).toBe(200)
    const peopleStatus = async () => {
      const response = await fetch(`${base}/api/status/people?${new URLSearchParams({ id: third })}`, { headers: firstHeaders })
      expect(response.status).toBe(200)
      return await response.json()
    }
    expect(await peopleStatus()).toMatchObject({ statuses: [expect.objectContaining({ userId: third, text: 'Working', clearsAt: null })] })

    const join = async (client: Awaited<ReturnType<typeof connect>>, room: number, status: 'ok' | 'error') => {
      const ref = String(room)
      client.socket.send(JSON.stringify([ref, ref, `rooms/${room}`, 'phx_join', {}]))
      await vi.waitFor(() => expect(client.frames.find((frame) => frame[1] === ref)?.[4]).toMatchObject({ status }))
    }
    await Promise.all([join(first, 1, 'ok'), join(second, 1, 'ok'), join(thirdSocket, 1, 'ok')])
    await Promise.all([join(first, 2, 'ok'), join(second, 2, 'ok'), join(thirdSocket, 2, 'error')])
    await Promise.all([join(first, 3, 'ok'), join(thirdSocket, 3, 'error')])

    const post = async (headers: typeof firstHeaders, room: number, body: string) => {
      const response = await fetch(`${base}/api/v1/posts`, { method: 'POST', headers, body: JSON.stringify({ room_id: room, body }) })
      expect(response.status).toBe(201)
      const { id } = (await response.json()) as { id: number }
      return String(id)
    }
    const heard = (client: Awaited<ReturnType<typeof connect>>, key: string) =>
      client.frames.some(([, , , event, payload]) => event === 'change' && payload.resource === 'posts' && payload.key === key)
    const hears = (client: Awaited<ReturnType<typeof connect>>, key: string) =>
      vi.waitFor(() => expect(heard(client, key)).toBe(true), { timeout: 20_000, interval: 100 })

    await hears(second, await post(firstHeaders, 1, 'Hello everyone'))
    const direct = await post(secondHeaders, 2, 'Hello to you')
    await hears(first, direct)
    const privatePost = await post(firstHeaders, 3, 'Private room')
    await hears(first, privatePost)
    await hears(thirdSocket, await post(firstHeaders, 1, 'Public marker'))
    expect(heard(thirdSocket, direct)).toBe(false)
    expect(heard(thirdSocket, privatePost)).toBe(false)

    const closed = new Promise((resolve) => thirdSocket.socket.once('close', resolve))
    await sql`update "user" set banned = true where id = ${third}`.execute(database.db)
    const afterBan = await post(firstHeaders, 1, 'After the ban')
    await hears(second, afterBan)
    await closed
    expect(heard(thirdSocket, afterBan)).toBe(false)
    expect(await peopleStatus()).toEqual({ statuses: [] })
    const ticket = await fetch(`${base}/api/relay/ticket`, { method: 'POST', headers: thirdHeaders, body: '{}' })
    expect([401, 403]).toContain(ticket.status)

    const roleLost = new Promise((resolve) => second.socket.once('close', resolve))
    await sql`update "user" set role = 'customer' where id = (select id from "user" where email = 'second@example.com')`.execute(database.db)
    const afterRoleLoss = await post(firstHeaders, 1, 'After losing a role')
    await hears(first, afterRoleLoss)
    await roleLost
    expect(heard(second, afterRoleLoss)).toBe(false)

    const deleted = new Promise((resolve) => first.socket.once('close', resolve))
    await sql`delete from "user" where id = ${user}`.execute(database.db)
    await deleted
  })

})

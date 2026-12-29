import { spawn, type ChildProcess } from 'node:child_process'
import { on } from 'node:events'
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { sql } from 'kysely'
import config from './app/protobase.config'
import { createUser, setUserRole, type AdminAuth } from '@protobase/server'
import { authSchemaMigration, captureSchemaSql, jobsSchemaSql, limitsSchemaSql, neededModules, notificationsSchemaSql, relaySchemaSql, statusSchemaSql } from '@protobase/server/internal/migrations'
import { createAuth, storeNames } from '@protobase/server/internal'
import { supabaseUsersView } from '../../packages/cli/src/supabase/auth-config'
import { sharedUsersMigration } from '../../packages/cli/src/supabase/shared-users-migration'
import { splitDump } from '../../packages/cli/src/supabase/statements'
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
const sharedMemberEmail = 'shared-member@example.com'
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

const installSharedUserStore = async (database: PostgresDatabase, auth: AdminAuth) => {
  const dump = await readFile(new URL('../../packages/cli/tests/supabase/fixtures/supabase-schema.sql', import.meta.url), 'utf8')
  const users = splitDump(dump).filter((part) => part.kind === 'statement' &&
    /^(CREATE SCHEMA auth;|CREATE TABLE auth\.(users|identities) |ALTER TABLE ONLY auth\.(users|identities)\n)/.test(part.text))
    .map(({ text }) => text).join('\n')
  await database.exec(users)
  const migration = await authSchemaMigration(auth)
  if (migration) await database.exec(migration)
  await database.exec(sharedUsersMigration())
}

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

describe.skipIf(!(await postgresTemplateReady('auth') && await postgresTemplateReady('empty'))).each([
  { store: 'own users', shared: false },
  { store: 'a shared user view', shared: true },
])('protobase dev with a relay and $store', ({ shared }) => {
  let database: PostgresDatabase
  let auth: AdminAuth
  let projectDir: string
  let dev: ChildProcess
  let base: string
  let user: string
  let third: string

  beforeAll(async () => {
    database = await openPostgresDatabase(shared ? 'empty' : 'auth')
    // The app has organizations off, so its store holds none, as one where they were never on: the template's default
    // organization would pin it to one (`pinnedOrganization`).
    if (!shared) await database.exec('delete from organization')
    const options = { ...config.auth, ...(shared && supabaseUsersView) }
    auth = createAuth({ ...options, database: { dialect: database.dialect, type: 'postgres', schemaName: options.schema }, baseURL: 'http://localhost', secret, mailer: false })
    if (shared) {
      await installSharedUserStore(database, auth)
      await database.exec(limitsSchemaSql())
    }
    user = String((await createUser(auth, { email: 'dev@example.com', name: 'dev', password, role: 'admin' })).id)
    const second = String((await createUser(auth, { email: 'second@example.com', name: 'Second', password, role: 'admin' })).id)
    third = String((await createUser(auth, { email: 'third@example.com', name: 'Third', password, role: 'admin' })).id)
    if (shared) await createUser(auth, { email: sharedMemberEmail, name: 'Shared member', password, role: 'admin' })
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
    if (shared) {
      const file = path.join(projectDir, 'protobase.config.ts')
      const source = (await readFile(file, 'utf8')).replace('export default defineConfig(', 'const config = defineConfig(')
      await writeFile(file, `${source}\nexport default defineConfig({ ...config, auth: ${JSON.stringify(options)} })\n`)
    }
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
    expect(signedIn.status, await signedIn.clone().text()).toBe(200)
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    return tokenHeaders({ ...headers, cookie })
  }

  const tokenHeaders = async (headers: { origin: string; cookie: string; 'content-type': string }) => {
    const response = await fetch(`${base}/api/auth/token`, { headers: { origin: base, cookie: headers.cookie } })
    expect(response.status, await response.clone().text()).toBe(200)
    const { token } = (await response.json()) as { token: string }
    return { ...headers, authorization: `Bearer ${token}` }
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
    const { ticket, url, channels } = (await answer.json()) as { ticket: string; url: string; channels: string[] }
    expect(url).toBe('/api/realtime/socket')

    const socket = new npmWs.WebSocket(`${base.replace(/^http/, 'ws')}${url}/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`, { headers: { origin: base } })
    onTestFinished(() => socket.close())
    const frames: [string | null, string | null, string, string, Record<string, unknown>][] = []
    socket.on('message', (data) => frames.push(JSON.parse(String(data))))
    await new Promise((resolve, reject) => (socket.once('open', resolve), socket.once('error', reject)))
    return { socket, frames, channels }
  }

  const joinTopic = async ({ socket, frames }: Awaited<ReturnType<typeof connect>>, channel: string, ref: string, status: 'ok' | 'error') => {
    socket.send(JSON.stringify([ref, ref, channel, 'phx_join', {}]))
    await vi.waitFor(() => expect(frames.find((frame) => frame[1] === ref && frame[3] === 'phx_reply')?.[4]).toMatchObject({ status }))
  }

  const post = async (headers: Awaited<ReturnType<typeof signIn>>, room: number, body: string) => {
    const response = await fetch(`${base}/api/v1/posts`, { method: 'POST', headers, body: JSON.stringify({ room_id: room, body }) })
    expect(response.status).toBe(201)
    const { id } = (await response.json()) as { id: number }
    return String(id)
  }
  const heard = (client: Awaited<ReturnType<typeof connect>>, key: string) =>
    client.frames.some(([, , , event, payload]) => event === 'change' && payload.resource === 'posts' && payload.key === key)
  const hears = (client: Awaited<ReturnType<typeof connect>>, key: string) =>
    vi.waitFor(() => expect(heard(client, key)).toBe(true), { timeout: 20_000, interval: 100 })

  const waitForGrants = async (client: Awaited<ReturnType<typeof connect>>, channels: readonly string[]) => {
    const missing = new Set(channels)
    for await (const [data] of on(client.socket, 'message', { close: ['close'] })) {
      const [join, ref, topic, event, payload] = JSON.parse(String(data))
      if (join === null && ref === null && topic === 'people' && event === 'joined') missing.delete(payload.channel)
      if (missing.size === 0) return
    }
    throw new Error(`The socket closed before it heard joined for ${[...missing].join(', ')}`)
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
    const directory = await fetch(`${base}/api/auth/organization/people`, { headers: { ...customerHeaders, 'accept-language': 'nl' } })
    expect(directory.status).toBe(403)
    expect(await directory.json()).toMatchObject({ message: 'Je account heeft geen toegang tot de personenlijst.' })

    await joinTopic(staff, 'rooms/1', '1', 'ok')
    await joinTopic(customer, 'rooms/1', '1', 'error')
    await joinTopic(customer, 'people/chat', '2', 'error')
    await joinTopic(customer, 'people', '3', 'ok')
    const edited = await fetch(`${base}/api/auth/update-user`, { method: 'POST', headers: customerHeaders, body: JSON.stringify({ name: 'Updated customer' }) })
    expect(edited.status).toBe(200)
    const session = await fetch(`${base}/api/auth/get-session`, { headers: customerHeaders })
    expect(await session.json()).toMatchObject({ user: { name: 'Updated customer' } })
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
    await vi.waitFor(() => {
      expect(customer.frames).toContainEqual([null, null, 'people', 'refresh', {}])
    }, { timeout: 15_000, interval: 100 })
    expect(customer.socket.readyState).toBe(npmWs.WebSocket.OPEN)
    await vi.waitFor(async () => {
      const history = await fetch(`${base}/api/notifications/history`, { headers: customerHeaders })
      expect(history.status).toBe(200)
      expect(await history.text()).toContain('Your order is ready')
    }, { timeout: 15_000, interval: 100 })
    expect(customer.frames.some(([, , , event]) => event === 'presence_changed')).toBe(false)
    expect(await sql`select id from jobs.job where name = 'relay.people-recheck'`.execute(database.db)).toMatchObject({ rows: [] })
  })

  if (shared) {
    it('withdraws relay access when a connected account disappears from the shared user view', async () => {
      const staffHeaders = await signedInAs('dev@example.com')
      const staff = await connect(staffHeaders)
      // Use a different account from the presence test, so this socket's disconnect grace cannot carry into it.
      const email = sharedMemberEmail
      const client = await connect(await signedInAs(email))
      const { rows: accounts } = await sql<{ id: string }>`select id from auth.users where email = ${email}`.execute(database.db)
      const id = accounts[0]!.id
      await joinTopic(staff, 'rooms/1', 'joined', 'ok')
      await joinTopic(client, 'people', 'control', 'ok')
      await joinTopic(client, 'rooms/1', 'joined', 'ok')
      for (const column of ['email', 'is_anonymous'] as const) {
        const change = (value: string | boolean | null) => sql`update auth.users set ${sql.id(column)} = ${value} where id = ${id}`.execute(database.db)
        const before = client.frames.length
        await change(column === 'email' ? null : true)
        try {
          const reply = await post(staffHeaders, 1, `After changing ${column}`)
          await hears(staff, reply)
          await vi.waitFor(() => {
            expect(client.frames.slice(before).some(([, , topic, event]) => topic === 'rooms/1' && event === 'phx_close')).toBe(true)
          }, { timeout: 15_000, interval: 100 })
          expect(heard(client, reply)).toBe(false)
          expect(client.socket.readyState).toBe(npmWs.WebSocket.OPEN)
          const sessions = auth.names.table('session')
          const { rows } = await sql`select id from ${sessions} where ${sessions.columns.user_id} = ${id}`.execute(database.db)
          expect(rows).toHaveLength(1)
        } finally {
          await Promise.all([waitForGrants(client, ['rooms/1']), change(column === 'email' ? email : false)])
        }
        await joinTopic(client, 'rooms/1', `restored:${column}`, 'ok')
      }
    })
  }

  it('updates chat and presence access on the same socket after a ban or role change', async () => {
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

    const join = (client: Awaited<ReturnType<typeof connect>>, room: number, status: 'ok' | 'error') => joinTopic(client, `rooms/${room}`, String(room), status)
    await Promise.all([joinTopic(first, 'people/chat', 'presence', 'ok'), joinTopic(second, 'people/chat', 'presence', 'ok'), joinTopic(second, 'people', 'control', 'ok')])
    await Promise.all([join(first, 1, 'ok'), join(second, 1, 'ok'), join(thirdSocket, 1, 'ok')])
    await Promise.all([join(first, 2, 'ok'), join(second, 2, 'ok'), join(thirdSocket, 2, 'error')])
    await Promise.all([join(first, 3, 'ok'), join(thirdSocket, 3, 'error')])

    await hears(second, await post(firstHeaders, 1, 'Hello everyone'))
    const direct = await post(secondHeaders, 2, 'Hello to you')
    await hears(first, direct)
    const privatePost = await post(firstHeaders, 3, 'Private room')
    await hears(first, privatePost)
    await hears(thirdSocket, await post(firstHeaders, 1, 'Public marker'))
    expect(heard(thirdSocket, direct)).toBe(false)
    expect(heard(thirdSocket, privatePost)).toBe(false)

    const users = auth.names.table('user')
    await sql`update ${users} set ${users.columns.banned} = true where id = ${third}`.execute(database.db)
    const afterBan = await post(firstHeaders, 1, 'After the ban')
    await hears(second, afterBan)
    const leaves = (client: Awaited<ReturnType<typeof connect>>, channel: string) =>
      vi.waitFor(() => expect(client.frames.some(([, , topic, event]) => topic === channel && event === 'phx_close')).toBe(true), { timeout: 15_000, interval: 100 })
    await leaves(thirdSocket, 'rooms/1')
    expect(heard(thirdSocket, afterBan)).toBe(false)
    expect(thirdSocket.socket.readyState).toBe(npmWs.WebSocket.OPEN)
    expect(await peopleStatus()).toEqual({ statuses: [] })
    const ticket = await fetch(`${base}/api/relay/ticket`, { method: 'POST', headers: thirdHeaders, body: '{}' })
    expect([401, 403]).toContain(ticket.status)

    const muted = await fetch(`${base}/api/status`, { method: 'PUT', headers: secondHeaders, body: JSON.stringify({ availability: 'do_not_disturb', text: null, clearsAt: null }) })
    expect(muted.status).toBe(200)
    const device = await fetch(`${base}/api/notifications/devices`, { method: 'POST', headers: secondHeaders, body: JSON.stringify({ kind: 'fcm', token: 'second-phone' }) })
    expect(device.status).toBe(200)
    const account = await sql<{ id: string }>`select id from ${users} where ${users.columns.email} = 'second@example.com'`.execute(database.db)
    const secondUser = account.rows[0]!.id
    const presenceOf = (status: string) => vi.waitFor(() => {
      expect(first.frames.find(([, , topic, event, payload]) =>
        topic === 'people/chat' && event === 'presence_changed' && payload.user === secondUser && payload.status === status)).toBeDefined()
    }, { timeout: 15_000, interval: 100 })
    await vi.waitFor(async () => {
      const { rows } = await sql<{ status: string }>`select status from presences where user_id = ${secondUser}`.execute(database.db)
      expect(rows[0]?.status).toBe('online')
    }, { timeout: 15_000, interval: 100 })
    await setUserRole(auth, { email: 'second@example.com', role: 'customer' })
    const afterRoleLoss = await post(firstHeaders, 1, 'After losing a role')
    await hears(first, afterRoleLoss)
    await Promise.all([leaves(second, 'rooms/1'), leaves(second, 'rooms/2'), leaves(second, 'people/chat'), presenceOf('offline')])
    expect(heard(second, afterRoleLoss)).toBe(false)
    await joinTopic(second, 'rooms/1', 'removed', 'error')
    expect(second.socket.readyState).toBe(npmWs.WebSocket.OPEN)
    const freshHeaders = await tokenHeaders(secondHeaders)
    const own = await fetch(`${base}/api/status`, { headers: freshHeaders })
    expect(await own.json()).toMatchObject({ status: { userId: secondUser, availability: 'do_not_disturb' } })
    const others = await fetch(`${base}/api/status/people?${new URLSearchParams({ id: secondUser })}`, { headers: firstHeaders })
    expect(await others.json()).toEqual({ statuses: [] })
    const denied = await fetch(`${base}/api/status`, { method: 'PUT', headers: { ...freshHeaders, 'accept-language': 'nl' }, body: JSON.stringify({ availability: 'busy', text: null, clearsAt: null }) })
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ detail: 'Je account kan geen status instellen.' })
    const notify = async () => {
      const response = await fetch(`${base}/api/functions/notify`, { method: 'POST', headers: freshHeaders, body: '{}' })
      expect(response.status).toBe(204)
    }
    const prior = (await sql<{ id: string }>`select id from jobs.job where name = 'notifications.send'`.execute(database.db)).rows.map(({ id }) => id)
    await notify()
    await vi.waitFor(async () => {
      const job = await sql`select state from jobs.job where name = 'notifications.send' and not (id = any(${prior}))`.execute(database.db)
      expect(job.rows).toEqual([{ state: 'completed' }])
    }, { timeout: 15_000, interval: 100 })
    const deliveries = path.join(projectDir, 'test-push-deliveries')
    await expect(readFile(deliveries, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    const cleared = await fetch(`${base}/api/status`, { method: 'DELETE', headers: freshHeaders })
    expect(cleared.status).toBe(204)
    await notify()
    await vi.waitFor(async () => {
      expect(await readFile(deliveries, 'utf8')).toBe('second-phone\n')
    }, { timeout: 15_000, interval: 100 })

    // The existing control channel announces the newly available topics. The same socket can join them again.
    first.frames.splice(0)
    const granted = ['rooms/1', 'rooms/2', 'people/chat']
    await Promise.all([waitForGrants(second, granted), setUserRole(auth, { email: 'second@example.com', role: 'admin' })])
    for (const channel of granted) {
      await joinTopic(second, channel, `granted:${channel}`, 'ok')
    }
    await hears(second, await post(firstHeaders, 1, 'After regaining a role'))
    await joinTopic(second, 'relay', 'own-presence', 'ok')
    second.socket.send(JSON.stringify(['own-presence', 'away', 'relay', 'presence', { status: 'away' }]))
    await presenceOf('away')
    second.socket.send(JSON.stringify(['own-presence', 'online', 'relay', 'presence', { status: 'online' }]))
    await presenceOf('online')

    const deleted = new Promise((resolve) => first.socket.once('close', resolve))
    await sql`delete from ${users} where id = ${user}`.execute(database.db)
    await deleted

  })

})

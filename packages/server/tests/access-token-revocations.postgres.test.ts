import { decodeJwt, jwtDecrypt } from 'jose'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { withAnonymous } from '../src/anonymous'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth } from '../src/better-auth/create-auth'
import { createOrganization } from '../src/better-auth/organizations/host'
import { createUser } from '../src/better-auth/users'
import { captureSchemaSql } from '../src/changes/capture-schema-sql'
import { createAdmin } from '../src/create-admin'
import { jobsSchemaSql } from '../src/jobs/jobs-module'
import { liveTokenKey } from '../src/live/token/live-key'
import { liveTokenSeconds } from '../src/live/token/live-subject'
import { storeNames } from '../src/better-auth/store/store-names'
import { relayModule } from '../src/relay/relay-module'
import { relayInput } from '../src/relay/relay-targets'
import { liveAccessSchemaSql, relaySchemaSql } from '../src/schema-modules/feature-schemas-sql'
import { moduleDifference } from '../src/schema-modules/module-difference'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'

// A personal access token follows live queries as its user: a read gives it a live token bound to the token, and a
// ticket of a socket that only follows live queries. Deleting the token, or banning its user, records it in
// changes.revocations and closes its sockets on the relay, in the transaction that does it, as a sign-out does a
// session's.

const origin = 'http://localhost:5173'
const password = 'correct horse battery'
const keys = { apiKey: 'tokens-api-key-0123456789abcdef0123', ticketKey: 'tokens-ticket-key-0123456789abcdef01' }
const rooms = resource('rooms').table('rooms').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).live()
// Alice and bob are both admins, a role that works in every organization.
const roles = defineRoles<'rooms'>({ admin: ['rooms.read'], user: ['rooms.read'] })
const channels = { rooms: {} }

describe.skipIf(!(await postgresTemplateReady('auth')))('personal access tokens on the relay', () => {
  let db: PostgresDatabase
  let app: ReturnType<typeof createAdmin>
  let auth: ReturnType<typeof createAuth>

  const post = (route: string, init: { cookie?: string; token?: string; body?: unknown } = {}) =>
    app.request(`${origin}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, ...(init.cookie && { cookie: init.cookie }), ...(init.token && { authorization: `Bearer ${init.token}` }) },
      body: JSON.stringify(init.body ?? {}),
    })

  // A personal access token the person makes on their account page, and its id.
  const newToken = async (email: string, body: object = { name: 'Sync' }) => {
    const signedIn = await post('/api/auth/sign-in/email', { body: { email, password } })
    expect(signedIn.status).toBe(200)
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    const created = await post('/api/auth/account/personal-access-tokens/create', { cookie, body })
    expect(created.status, await created.clone().text()).toBe(200)
    const { token, personalAccessToken } = (await created.json()) as { token: string; personalAccessToken: { id: string } }
    return { token, id: personalAccessToken.id, cookie }
  }

  // The live token a read of rooms gives the bearer, decrypted.
  const liveToken = async (bearer: string) => {
    const read = await app.request(`${origin}/api/v1/rooms?limit=1`, { headers: { authorization: `Bearer ${bearer}`, prefer: 'live', origin } })
    expect(read.status).toBe(200)
    const token = read.headers.get('protobase-live')
    return token === null ? undefined : (await jwtDecrypt(token, await liveTokenKey(keys.ticketKey))).payload
  }

  const revoked = async (sid: string) => (await sql<{ exp: string }>`select exp::text from changes.revocations where sid = ${sid}`.execute(db.db)).rows.map((row) => Number(row.exp))
  const closes = async (sid: string) =>
    (await sql<{ payload: { sessions: string[] } }>`select data as payload from jobs.job where name = 'relay.close-sessions'`.execute(db.db)).rows.filter((row) => row.payload.sessions.includes(sid)).length
  const epoch = () => Date.now() / 1000

  beforeAll(async () => {
    db = await openPostgresDatabase('auth')
    auth = createAuth({ database: { dialect: db.dialect, type: 'postgres' }, baseURL: origin, secret: 'tokens-test-secret-0123456789abcdefgh', mailer: false, signInPerMinute: 100, organizations: { default: { id: 'default', name: 'Default', slug: 'default' } }, personalAccessTokens: { prefix: 'rooms_' } })
    await auth.$context
    await createUser(auth, { email: 'alice@example.com', name: 'alice', password })
    await createUser(auth, { email: 'bob@example.com', name: 'bob', password, role: 'admin' })
    // Each signs in to an organization of their own, which a token works in.
    await createOrganization(auth, { name: 'Alice', slug: 'alice', owner: 'alice@example.com' })
    await createOrganization(auth, { name: 'Bob', slug: 'bob', owner: 'bob@example.com' })
    await db.exec(jobsSchemaSql())
    await db.exec('create table rooms (id integer generated always as identity primary key, name text not null)')
    await db.exec(captureSchemaSql([rooms.toModel()]))
    await db.exec(relaySchemaSql(auth, channels, [rooms.toModel()]))
    // As the changes service's migration creates it.
    await db.exec('create table changes.revocations (sid text not null, exp bigint not null)')
    // The access id the live tokens carry, which a release's migrate records.
    await db.exec(liveAccessSchemaSql())
    await db.exec("insert into relay.live_access (id, config) values ('a1', '')")
    app = createAdmin({ resources: [rooms], db: db.db, authenticate: withAnonymous(betterAuthAuthenticator({ auth }), roles), auth, realtime: { relay: { url: 'http://127.0.0.1:9', app: 'chat', ...keys, channels } }, options: { roles }, liveAccess: 'a1' })
  })

  afterAll(async () => {
    await db?.close()
  })

  it('reads its triggers back as written, so a migration writes them no more, and again once one is off', async () => {
    const input = relayInput(channels, [rooms.toModel()], storeNames(auth))
    const written = await relayModule.read(db.db, input)
    expect(Object.keys(written?.resources?.access_tokens ?? {})).toEqual(['token'])
    expect(moduleDifference(relayModule, input, written).sql).toBeUndefined()
    await db.exec('alter table "user" disable trigger relay_access_token_user_banned')
    expect(moduleDifference(relayModule, input, await relayModule.read(db.db, input)).sql).toContain('create trigger relay_access_token_user_banned')
    await db.exec('alter table "user" enable trigger relay_access_token_user_banned')
  })

  it("binds a read's live token and a live-only ticket to the token, and refuses channels", async () => {
    const { token, id } = await newToken('bob@example.com', { name: 'Sync', expiresInDays: 30 })
    const session = await betterAuthAuthenticator({ auth })(new Request(origin, { headers: { authorization: `Bearer ${token}` } }))
    expect(session.client).toEqual({ id: `personal-access-token:${id}`, scopes: ['api'], expiresAt: session.accessToken!.expiresAt })
    expect(await session.memberships?.()).toContainEqual({ tenant: session.tenant, roles: ['admin'] })
    const live = (await liveToken(token))!
    const userId = String((await sql<{ id: string }>`select id from "user" where email = 'bob@example.com'`.execute(db.db)).rows[0]!.id)
    expect(live).toMatchObject({ sub: userId, sid: `personal-access-token:${id}` })
    expect(live.exp).toBeLessThanOrEqual(Math.ceil(epoch()) + liveTokenSeconds)

    const answer = await post('/api/relay/ticket', { token })
    expect(answer.status).toBe(200)
    const { ticket, channels: listed } = (await answer.json()) as { ticket: string; channels: string[] }
    expect(listed).toEqual([])
    expect(decodeJwt(ticket)).toMatchObject({ sub: userId, sid: `personal-access-token:${id}`, channels: [], live_only: true })
    expect((await post('/api/relay/ticket', { token, body: { channels: ['rooms/1'] } })).status).toBe(403)
  })

  it('records a revoked token, past the expiry of the live token it gave, and closes its sockets', async () => {
    const { token, id, cookie } = await newToken('bob@example.com')
    const live = (await liveToken(token))!
    expect((await post('/api/auth/account/personal-access-tokens/revoke', { cookie, body: { id } })).status).toBe(200)
    const sid = `personal-access-token:${id}`
    const [exp, ...others] = await revoked(sid)
    expect(others).toEqual([])
    expect(exp).toBeGreaterThanOrEqual(live.exp!)
    expect(await closes(sid)).toBe(1)
    expect((await post('/api/relay/ticket', { token })).status).toBe(401)
  })

  it('records a token that expires within the hour at its own expiry', async () => {
    const { id } = await newToken('bob@example.com')
    const end = Math.floor(epoch()) + 600
    await sql`update personal_access_token set expires_at = to_timestamp(${end}) where id = ${id}`.execute(db.db)
    await sql`delete from personal_access_token where id = ${id}`.execute(db.db)
    expect(await revoked(`personal-access-token:${id}`)).toEqual([end])
  })

  it("records each of a user's tokens when they are banned, and nothing for another change of them", async () => {
    const first = await newToken('alice@example.com')
    const second = await newToken('alice@example.com')
    const { internalAdapter } = await auth.$context
    const alice = (await internalAdapter.findUserByEmail('alice@example.com'))!.user.id
    await internalAdapter.updateUser(alice, { name: 'Alice' })
    expect(await revoked(`personal-access-token:${first.id}`)).toEqual([])
    await internalAdapter.updateUser(alice, { banned: true })
    expect(await revoked(`personal-access-token:${first.id}`)).toHaveLength(1)
    expect(await revoked(`personal-access-token:${second.id}`)).toHaveLength(1)
    expect(await closes(`personal-access-token:${first.id}`)).toBe(1)
    // A user who is banned already is not banned again by another change.
    await internalAdapter.updateUser(alice, { banReason: 'spam' })
    expect(await revoked(`personal-access-token:${first.id}`)).toHaveLength(1)
  })
})

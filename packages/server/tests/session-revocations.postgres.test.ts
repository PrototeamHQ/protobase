import { randomBytes } from 'node:crypto'
import { jwtDecrypt } from 'jose'
import { Kysely, PostgresDialect, sql } from 'kysely'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { withAnonymous } from '../src/anonymous'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth } from '../src/better-auth/create-auth'
import { createUser } from '../src/better-auth/users'
import { captureSchemaSql } from '../src/changes/capture-schema-sql'
import { createAdmin } from '../src/create-admin'
import { jobsSchemaSql } from '../src/jobs/jobs-module'
import { liveTokenKey } from '../src/live/token/live-key'
import { liveTokenSeconds } from '../src/live/token/live-subject'
import { sessionsSql } from '../src/relay/sessions-sql'
import { liveAccessSchemaSql, relaySchemaSql } from '../src/schema-modules/feature-schemas-sql'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'
import { databaseUrl } from '../../../scripts/test-db/templates'

// Ending a sign-in session records it in changes.revocations, the table the changes service creates and reads, in the
// transaction that deletes the session, so the session's live tokens stop getting changes; an app without the table
// writes nothing and gives no live tokens, and one whose role may not insert into it cannot sign out.

const origin = 'http://localhost:5173'
const password = 'correct horse battery'
const keys = { apiKey: 'revocations-api-key-0123456789abcdef', ticketKey: 'revocations-ticket-key-0123456789abc' }
const rooms = resource('rooms').table('rooms').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).live()
// The first person, alice, is the app's admin.
const roles = defineRoles<'rooms'>({ admin: ['rooms.read'], user: ['rooms.read'] })
const channels = { rooms: {} }
// As the changes service's migration creates it.
const revocationsTable = 'create table changes.revocations (sid text not null, exp bigint not null)'

type Revocation = { sid: string; exp: string; xmin: string }

describe.skipIf(!(await postgresTemplateReady('auth')))('session revocations', () => {
  let db: PostgresDatabase
  let app: ReturnType<typeof createAdmin>
  // A role that is not a superuser and may not insert into changes.revocations, cluster-wide, so dropped at the end.
  const limited = `revocations_${randomBytes(4).toString('hex')}`

  // The app on a database: the same dialect for its auth store and its Kysely.
  const appOn = (dialect: PostgresDialect, database: Kysely<any>) => {
    const auth = createAuth({ database: { dialect, type: 'postgres' }, baseURL: origin, secret: 'revocations-test-secret-0123456789abcd', mailer: false, signInPerMinute: 100 })
    return { auth, app: createAdmin({ resources: [rooms], db: database, authenticate: withAnonymous(betterAuthAuthenticator({ auth }), roles), auth, realtime: { relay: { url: 'http://127.0.0.1:9', app: 'chat', ...keys, channels } }, options: { roles }, liveAccess: 'a1' }) }
  }

  const post = (route: string, cookie?: string, body: unknown = {}, on = app) =>
    on.request(`${origin}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...(cookie && { cookie }) }, body: JSON.stringify(body) })

  // A new sign-in session of the person: its cookie, its id and the bearer token that names it.
  const signIn = async (email: string, on = app) => {
    const answer = await post('/api/auth/sign-in/email', undefined, { email, password }, on)
    expect(answer.status).toBe(200)
    const cookie = answer.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    const session = (await (await on.request(`${origin}/api/auth/get-session`, { headers: { cookie, origin } })).json()) as { session: { id: string } }
    const { token } = (await (await on.request(`${origin}/api/auth/token`, { headers: { cookie, origin } })).json()) as { token: string }
    return { cookie, id: session.session.id, token }
  }

  // The live token a read of rooms gives the session, decrypted; undefined when it gives none.
  const liveToken = async (bearer: string) => {
    const read = await app.request(`${origin}/api/v1/rooms?limit=1`, { headers: { authorization: `Bearer ${bearer}`, prefer: 'live', origin } })
    expect([read.status, read.status === 200 ? '' : await read.text()]).toEqual([200, ''])
    const token = read.headers.get('protobase-live')
    return token === null ? undefined : (await jwtDecrypt(token, await liveTokenKey(keys.ticketKey))).payload
  }

  const revocations = async () => (await sql<Revocation>`select sid, exp::text, xmin::text from changes.revocations order by sid`.execute(db.db)).rows
  const sessionCount = async (id: string) => Number((await sql<{ n: string }>`select count(*) as n from session where id = ${id}`.execute(db.db)).rows[0]!.n)
  const epoch = () => Date.now() / 1000

  beforeAll(async () => {
    db = await openPostgresDatabase('auth')
    const on = appOn(db.dialect, db.db)
    app = on.app
    const { auth } = on
    await auth.$context
    for (const name of ['alice', 'bob']) await createUser(auth, { email: `${name}@example.com`, name, password })
    await db.exec(jobsSchemaSql())
    await db.exec('create table rooms (id integer generated always as identity primary key, name text not null)')
    await db.exec(captureSchemaSql([rooms.toModel()]))
    await db.exec(relaySchemaSql(auth, channels, [rooms.toModel()]))
    // The access id the live tokens carry, which a release's migrate records.
    await db.exec(liveAccessSchemaSql())
    await db.exec("insert into relay.live_access (id, config) values ('a1', '')")
  })

  afterAll(async () => {
    await db?.close()
    const admin = new pg.Client({ connectionString: databaseUrl('postgres') })
    await admin.connect()
    await admin.query(`drop role if exists ${limited}`)
    await admin.query(`drop role if exists ${limited}_owner`)
    await admin.end()
  })

  it('signs out and gives no live token while the database has no changes.revocations', async () => {
    const { cookie, id, token } = await signIn('alice@example.com')
    expect(await liveToken(token)).toBeUndefined()
    expect((await post('/api/auth/sign-out', cookie)).status).toBe(200)
    expect(await sessionCount(id)).toBe(0)
    expect((await sql<{ found: boolean }>`select to_regclass('changes.revocations') is not null as found`.execute(db.db)).rows[0]!.found).toBe(false)
  })

  it("records a sign-out with its session's id, past the expiry of the live token it gave", async () => {
    await db.exec(revocationsTable)
    const { cookie, id, token: bearer } = await signIn('alice@example.com')
    const token = (await liveToken(bearer))!
    expect(token.sid).toBe(id)
    const before = epoch()
    expect((await post('/api/auth/sign-out', cookie)).status).toBe(200)
    const after = epoch()
    const [row, ...others] = await revocations()
    expect(others).toEqual([])
    expect(row!.sid).toBe(id)
    expect(Number(row!.exp)).toBeGreaterThanOrEqual(token.exp!)
    expect(Number(row!.exp)).toBeGreaterThanOrEqual(Math.ceil(before) + liveTokenSeconds)
    expect(Number(row!.exp)).toBeLessThanOrEqual(Math.ceil(after) + liveTokenSeconds)
    expect(await sessionCount(id)).toBe(0)
  })

  it('records a session ending within the hour at its own end, and one already ended not at all', async () => {
    const soon = await signIn('bob@example.com')
    const ended = await signIn('bob@example.com')
    const end = Math.floor(epoch()) + 600
    await sql`update session set expires_at = to_timestamp(${end}) where id = ${soon.id}`.execute(db.db)
    await sql`update session set expires_at = now() - interval '1 minute' where id = ${ended.id}`.execute(db.db)
    await sql`delete from session where id in (${soon.id}, ${ended.id})`.execute(db.db)
    const written = (await revocations()).filter((row) => row.sid === soon.id || row.sid === ended.id)
    expect(written.map(({ sid, exp }) => ({ sid, exp }))).toEqual([{ sid: soon.id, exp: String(end) }])
  })

  it("records each of a person's sessions a revoke-all ends, in one transaction, and deletes the revocations past their expiry", async () => {
    await sql`insert into changes.revocations (sid, exp) values ('long-gone', ${Math.floor(epoch()) - 1})`.execute(db.db)
    const phone = await signIn('bob@example.com')
    const laptop = await signIn('bob@example.com')
    expect((await post('/api/auth/revoke-sessions', laptop.cookie)).status).toBe(200)
    const rows = await revocations()
    expect(rows.map((row) => row.sid)).not.toContain('long-gone')
    const revoked = rows.filter((row) => row.sid === phone.id || row.sid === laptop.id)
    expect(revoked).toHaveLength(2)
    expect(revoked[0]!.xmin).toBe(revoked[1]!.xmin)
  })

  it('writes nothing for a session end that rolls back', async () => {
    const { id } = await signIn('alice@example.com')
    const client = await db.pool().connect()
    try {
      await client.query('begin')
      await client.query('delete from session where id = $1', [id])
      expect((await client.query('select sid from changes.revocations where sid = $1', [id])).rows).toHaveLength(1)
    } finally {
      await client.query('rollback')
      client.release()
    }
    expect((await revocations()).filter((row) => row.sid === id)).toEqual([])
    expect(await sessionCount(id)).toBe(1)
  })

  it('fails a sign-out whose role may not insert into changes.revocations, ending nothing', async () => {
    // Owner of everything the test's superuser made, through membership, but not of changes.revocations, on which it
    // may only read and delete.
    const owner = (await sql<{ name: string }>`select current_user as name`.execute(db.db)).rows[0]!.name
    await db.exec(`create role ${limited} nologin; grant ${owner} to ${limited}; create role ${limited}_owner nologin;
      alter table changes.revocations owner to ${limited}_owner; grant select, delete on changes.revocations to ${limited}`)
    const dialect = new PostgresDialect({ pool: db.pool({ options: `-c role=${limited}` }) })
    const { app: limitedApp } = appOn(dialect, new Kysely<any>({ dialect }))
    const { cookie, id } = await signIn('alice@example.com', limitedApp)
    expect((await post('/api/auth/sign-out', cookie, {}, limitedApp)).status).toBeGreaterThanOrEqual(500)
    expect(await sessionCount(id)).toBe(1)
    expect((await revocations()).filter((row) => row.sid === id)).toEqual([])
  })

  // Last: it writes the shared trigger function again, for this table.
  it('records the end of a sessions table whose end column has the name of its own variable', async () => {
    await db.exec(`create table other_sessions (id text primary key, ended_at timestamptz not null);
      ${sessionsSql('other_sessions', '"ended_at"').join(';\n')};
      insert into other_sessions values ('other', now() + interval '10 minutes')`)
    const end = Math.ceil(Number((await sql<{ end: string }>`select extract(epoch from ended_at) as end from other_sessions`.execute(db.db)).rows[0]!.end))
    await sql`delete from other_sessions`.execute(db.db)
    expect((await revocations()).filter((row) => row.sid === 'other').map((row) => row.exp)).toEqual([String(end)])
  })
})

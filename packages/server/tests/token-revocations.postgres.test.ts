import { sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { authSchemaMigration } from '../src/better-auth/auth-schema'
import { limitsSchemaSql } from '../src/schema-modules/feature-schemas-sql'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth, loadAuthPlugins, type CreateAuthOptions } from '../src/better-auth/create-auth'
import { createOrganization } from '../src/better-auth/organizations/host'
import type { AuthContext } from '../src/better-auth/organizations/store'
import { readRevocations } from '../src/better-auth/revocations/revocation-reads'
import { storeSqlOf } from '../src/better-auth/store/store-sql'
import { createUser } from '../src/better-auth/users'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { watchStatements } from '../../../test-support/query-plans'

// Real Postgres, as the copy of the revocations is read again on real time, about every second, and the triggers that
// write them are what is under test.
vi.setConfig({ testTimeout: 30_000 })

const ready = await postgresTemplateReady('empty')
const origin = 'http://localhost:5173'
const password = 'correct-horse-battery-staple'

let apps = 0

// An app on an empty database its auth migration makes the store in, with Ana and Bob, who sign in with a password.
const serve = async (more: Partial<CreateAuthOptions> = {}) => {
  const store = await openPostgresDatabase('empty')
  const watched = watchStatements(store)
  const options: CreateAuthOptions = { database: { dialect: watched.dialect, type: 'postgres' }, baseURL: origin, secret: 'test-secret-test-secret-test-secret-1234', mailer: false, roles: { admin: 'Admin', sales: 'Sales', support: 'Support' }, ...more }
  const auth = createAuth(options, await loadAuthPlugins(options))
  await store.exec((await authSchemaMigration(auth))!)
  await store.exec(limitsSchemaSql())
  await createUser(auth, { email: 'ana@example.com', password, name: 'Ana', role: 'admin' })
  await createUser(auth, { email: 'bob@example.com', password, name: 'Bob', role: 'sales' })
  const authenticate = betterAuthAuthenticator({ auth })
  // Each app signs in from an address of its own, so the sign-in rate limit, kept per process, counts its own sign-ins.
  const address = `10.0.0.${++apps}`
  const request = (path: string, init: { cookie?: string; body?: unknown } = {}) =>
    auth.handler(
      new Request(`${origin}${path}`, {
        method: init.body === undefined ? 'GET' : 'POST',
        headers: { origin, 'x-forwarded-for': address, ...(init.body !== undefined && { 'content-type': 'application/json' }), ...(init.cookie && { cookie: init.cookie }) },
        ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      }),
    )
  const signIn = async (email: string) => {
    const response = await request('/api/auth/sign-in/email', { body: { email, password } })
    expect(response.status).toBe(200)
    return response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
  }
  const tokenOf = async (cookie: string) => ((await (await request('/api/auth/token', { cookie })).json()) as { token: string }).token
  const call = (token: string) => Promise.resolve().then(() => authenticate(new Request(`${origin}/api/things`, { headers: { authorization: `Bearer ${token}` } })))
  // Whether the token is refused once the copy of the revocations is read again, within a few seconds.
  const refusedSoon = (token: string) => vi.waitFor(() => expect(call(token)).rejects.toMatchObject({ status: 401 }), { timeout: 5000, interval: 200 })
  return { store, auth, signIn, tokenOf, call, refusedSoon, request, ...watched }
}

describe.skipIf(!ready)('tokens checked against the revocations', () => {
  it('cost a request no query, and the copy is read about once a second', async () => {
    const { signIn, tokenOf, call, sent, forget } = await serve()
    const token = await tokenOf(await signIn('bob@example.com'))
    await call(token)
    forget()
    await call(token)
    await call(token)
    expect(sent).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 1100))
    await call(token)
    await vi.waitFor(() => expect(sent.map(({ text }) => text)).toEqual([expect.stringContaining('token_revocation')]))
  })

  it('end a signed-out session within seconds, leave the person’s other sessions working, and refuse a new token', async () => {
    const { signIn, tokenOf, call, refusedSoon, request } = await serve()
    const laptop = await signIn('bob@example.com')
    const phone = await signIn('bob@example.com')
    const [laptopToken, phoneToken] = [await tokenOf(laptop), await tokenOf(phone)]
    await call(laptopToken)
    expect((await request('/api/auth/sign-out', { cookie: laptop, body: {} })).status).toBe(200)
    await refusedSoon(laptopToken)
    expect(await call(phoneToken)).toMatchObject({ user: { id: expect.any(String) } })
    expect((await request('/api/auth/token', { cookie: laptop })).status).toBe(401)
  })

  it("end a user's tokens when their role changes, is banned or deleted, and a refresh gets a token that works", async () => {
    const { store, signIn, tokenOf, call, refusedSoon } = await serve()
    const cookie = await signIn('bob@example.com')
    const token = await tokenOf(cookie)
    await call(token)
    await store.exec(`update "user" set role = 'support' where email = 'bob@example.com'`)
    await refusedSoon(token)
    const fresh = await tokenOf(cookie)
    expect(await call(fresh)).toMatchObject({ user: { roles: ['support'] } })
    // A change elsewhere on the row, such as the name, revokes nothing.
    await store.exec(`update "user" set name = 'Robert' where email = 'bob@example.com'`)
    await new Promise((resolve) => setTimeout(resolve, 2100))
    expect(await call(fresh)).toMatchObject({ user: { roles: ['support'] } })
    await store.exec(`update "user" set banned = true where email = 'bob@example.com'`)
    await refusedSoon(fresh)
    const ana = await tokenOf(await signIn('ana@example.com'))
    await store.exec(`delete from "user" where email = 'ana@example.com'`)
    await refusedSoon(ana)
  })

  it('end a token issued while a role change was open once it commits, and accept one issued after', async () => {
    const { store, signIn, tokenOf, call, refusedSoon } = await serve()
    const cookie = await signIn('bob@example.com')
    const pool = store.pool()
    const open = await pool.connect()
    await open.query('begin')
    await open.query(`update "user" set role = 'support' where email = 'bob@example.com'`)
    // A token issued now reads Bob's revision without waiting for the open change, and his old role.
    const token = await tokenOf(cookie)
    expect(await call(token)).toMatchObject({ user: { roles: ['sales'] } })
    await open.query('commit')
    open.release()
    await refusedSoon(token)
    const fresh = await tokenOf(cookie)
    await new Promise((resolve) => setTimeout(resolve, 2100))
    expect(await call(fresh)).toMatchObject({ user: { roles: ['support'] } })
  })

  it('apply a revocation that a deadlock rolled back, by trying it again', async () => {
    const { store, auth, signIn } = await serve()
    await createUser(auth, { email: 'cas@example.com', password, name: 'Cas', role: 'sales' })
    const users = (await sql<{ id: string; email: string }>`select id, email from "user" order by id`.execute(store.db)).rows
    // By user id, the order a batch raises the revisions in; the holder and the batch each end a session of the first and the third.
    for (const at of [0, 0, 1, 2, 2]) await signIn(users[at]!.email)
    const sessions = (await sql<{ id: string; user_id: string }>`select id, user_id from session order by user_id, id`.execute(store.db)).rows
    const [first, second, third] = users.map(({ id }) => id)
    const of = (user: string) => sessions.filter(({ user_id }) => user_id === user).map(({ id }) => id)
    const pool = store.pool()
    const holder = await pool.connect()
    const batch = await pool.connect()
    const gate = await pool.connect()
    const blocked = (count: number) => vi.waitFor(async () => expect((await pool.query('select count(*)::int as n from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0')).rows[0].n).toBe(count), { timeout: 10_000 })
    // Destroyed rather than returned, so a failure here leaves no open transaction to hold up the clone's cleanup.
    try {
      // Postgres rolls back the session whose wait closes the circle, once it waited `deadlock_timeout`; the holder waits
      // longer than the test, so that is always the batch.
      await holder.query("set deadlock_timeout = '1min'")
      await holder.query('begin')
      await holder.query('delete from session where id = $1', [of(third!)[0]])
      await gate.query('begin')
      await gate.query('insert into token_revision (id, rev) values ($1, 1)', [second])
      // The batch raises the first's revision and waits for the second's, which the gate holds; the holder waits for the first's.
      await batch.query('begin')
      const batched = batch.query('delete from session where id in ($1, $2, $3)', [of(first!)[1], of(second!)[0], of(third!)[1]])
      await blocked(1)
      const held = holder.query('delete from session where id = $1', [of(first!)[0]])
      await blocked(2)
      // Through the gate the batch waits for the third's, which the holder holds: its raise is rolled back, and tries again
      // once the holder is through.
      await gate.query('rollback')
      await held
      await holder.query('commit')
      await batched
      await batch.query('commit')
    } finally {
      holder.release(true)
      batch.release(true)
      gate.release(true)
    }
    const revisions = (await sql<{ rev: string }>`select rev from token_revision order by id`.execute(store.db)).rows.map(({ rev }) => Number(rev))
    expect(revisions).toEqual([2, 1, 2])
    expect(Number((await sql<{ n: string }>`select count(*) as n from token_revocation`.execute(store.db)).rows[0]!.n)).toBe(5)
  })

  it('revoke when the revision column has the name of a variable of the revoking function', async () => {
    const { store, signIn, tokenOf, refusedSoon, request } = await serve({ tables: { token_revision: { columns: { rev: 'attempt' } } } })
    const cookie = await signIn('bob@example.com')
    const token = await tokenOf(cookie)
    expect((await request('/api/auth/sign-out', { cookie, body: {} })).status).toBe(200)
    await refusedSoon(token)
    expect((await sql<{ attempt: string }>`select attempt from token_revision`.execute(store.db)).rows.map(({ attempt }) => Number(attempt))).toEqual([1])
  })

  it("check a token in the store with check 'database' or for a role databaseRoles lists", async () => {
    for (const tokens of [{ check: 'database' as const }, { databaseRoles: ['sales'] }]) {
      const { signIn, tokenOf, call, sent, forget, request } = await serve({ tokens })
      const cookie = await signIn('bob@example.com')
      const token = await tokenOf(cookie)
      forget()
      await call(token)
      expect(sent.some(({ text }) => text.includes('"session"'))).toBe(true)
      await request('/api/auth/sign-out', { cookie, body: {} })
      await expect(call(token)).rejects.toMatchObject({ status: 401 })
    }
  })

  it("end a member's tokens when their membership changes", async () => {
    const { store, auth, signIn, tokenOf, call, refusedSoon } = await serve({ organizations: { create: 'everyone', default: { id: 'main', name: 'Main', slug: 'main' } } })
    await createOrganization(auth, { name: 'Acme', slug: 'acme', owner: 'bob@example.com' })
    const token = await tokenOf(await signIn('bob@example.com'))
    await call(token)
    const count = async () => Number((await sql<{ count: string }>`select count(*) from token_revocation`.execute(store.db)).rows[0]!.count)
    // One entry for Bob, though the changed row names him both before and after.
    const unchanged = await count()
    await store.exec(`update member set role = 'admin' where user_id = (select id from "user" where email = 'bob@example.com')`)
    expect(await count()).toBe(unchanged + 1)
    await refusedSoon(token)
  })

  it('end the token of someone who entered a deleted organization through a global role, and leave other organizations’ tokens working', async () => {
    const { auth, store, signIn, tokenOf, call, refusedSoon } = await serve({ organizations: { create: 'everyone', default: { id: 'main', name: 'Main', slug: 'main' } } })
    await createUser(auth, { email: 'cleo@example.com', password, name: 'Cleo', role: 'support' })
    await createOrganization(auth, { id: 'acme', name: 'Acme', slug: 'acme', owner: 'cleo@example.com' })
    await createOrganization(auth, { id: 'globex', name: 'Globex', slug: 'globex', owner: 'bob@example.com' })
    // Ana, an admin, is a member of neither: she enters each through her global role, in a session of its own, as the
    // server's switch route does.
    const entered = async (organizationId: string) => {
      const cookie = await signIn('ana@example.com')
      await sql`update session set active_organization_id = ${organizationId} where id = (select id from session order by created_at desc, id desc limit 1)`.execute(store.db)
      return tokenOf(cookie)
    }
    const [inAcme, inGlobex] = [await entered('acme'), await entered('globex')]
    const bob = await tokenOf(await signIn('bob@example.com'))
    expect(await call(inAcme)).toMatchObject({ tenant: 'acme' })
    await store.exec(`delete from organization where id = 'acme'`)
    await refusedSoon(inAcme)
    expect(await call(inGlobex)).toMatchObject({ tenant: 'globex' })
    expect(await call(bob)).toMatchObject({ tenant: 'globex' })
  })

  it('keep an entry a day from when the cleanup first saw it committed, and then delete it', async () => {
    const { store, auth, signIn } = await serve()
    const clean = auth.cleanTokenRevocations
    const entries = async () => (await sql<{ visible: boolean }>`select visible_since is not null as visible from token_revocation`.execute(store.db)).rows.map(({ visible }) => visible)
    expect((await auth.handler(new Request('http://localhost:5173/api/auth/sign-out', { method: 'POST', headers: { origin: 'http://localhost:5173', cookie: await signIn('bob@example.com') } }))).status).toBe(200)
    // Written long ago, by its own time, but seen committed only now: kept.
    await store.exec(`update token_revocation set revoked_at = revoked_at - interval '2 days'`)
    await clean()
    expect(await entries()).toEqual([true])
    await clean()
    expect(await entries()).toEqual([true])
    await store.exec(`update token_revocation set visible_since = visible_since - interval '1 day 6 minutes'`)
    await clean()
    expect(await entries()).toEqual([])
  })

  it('end a token issued while a revoking transaction stayed open past the cleanups, once it commits', async () => {
    const { store, auth, signIn, tokenOf, call, refusedSoon } = await serve()
    const clean = auth.cleanTokenRevocations
    const cookie = await signIn('bob@example.com')
    const pool = store.pool()
    const open = await pool.connect()
    try {
      await open.query('begin')
      await open.query(`update "user" set role = 'support' where email = 'bob@example.com'`)
      // The entry is a day old by its own time, as if the transaction had stayed open that long; the cleanups meanwhile
      // see nothing of it.
      await open.query(`update token_revocation set revoked_at = revoked_at - interval '2 days'`)
      await clean()
      const token = await tokenOf(cookie)
      expect(await call(token)).toMatchObject({ user: { roles: ['sales'] } })
      await open.query('commit')
      await clean()
      await refusedSoon(token)
    } finally {
      open.release(true)
    }
    expect(Number((await sql<{ n: string }>`select count(*) as n from token_revocation`.execute(store.db)).rows[0]!.n)).toBe(1)
  })

  it('read after a snapshot an entry whose transaction began before ones that were read, once it commits', async () => {
    const { store, auth, signIn, request } = await serve()
    const revocations = storeSqlOf((await auth.$context) as unknown as AuthContext)
    const ana = await signIn('ana@example.com')
    const pool = store.pool()
    const open = await pool.connect()
    try {
      // Bob's role change writes its entry first and commits last; Ana's sign-out, after it, is read before it commits.
      await open.query('begin')
      await open.query(`update "user" set role = 'support' where email = 'bob@example.com'`)
      expect((await request('/api/auth/sign-out', { cookie: ana, body: {} })).status).toBe(200)
      const first = await readRevocations(revocations)
      expect(first).toMatchObject({ whole: true, users: [], sessions: [{ rev: 1 }] })
      await open.query('commit')
      const second = await readRevocations(revocations, first.snapshot)
      expect(second).toMatchObject({ whole: false, users: [{ rev: 1 }], sessions: [] })
      expect(await readRevocations(revocations, second.snapshot)).toMatchObject({ whole: false, users: [], sessions: [] })
    } finally {
      open.release(true)
    }
  })

  it('read the whole table after a snapshot the database is behind, as when it was restored from a backup', async () => {
    const { auth, signIn, request } = await serve()
    const revocations = storeSqlOf((await auth.$context) as unknown as AuthContext)
    expect((await request('/api/auth/sign-out', { cookie: await signIn('ana@example.com'), body: {} })).status).toBe(200)
    expect(await readRevocations(revocations, '4000000000:4000000000:')).toMatchObject({ whole: true, sessions: [{ rev: 1 }] })
  })
})

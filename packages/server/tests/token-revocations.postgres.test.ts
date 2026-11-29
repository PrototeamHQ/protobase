import { sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { authSchemaMigration } from '../src/better-auth/auth-schema'
import { limitsSchemaSql } from '../src/schema-modules/feature-schemas-sql'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth, loadAuthPlugins, type CreateAuthOptions } from '../src/better-auth/create-auth'
import { createOrganization } from '../src/better-auth/organizations/host'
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

  it('end a token issued while a role change was open once it commits, and write the next entry only after it', async () => {
    const { store, signIn, tokenOf, call, refusedSoon, request } = await serve()
    const laptop = await signIn('bob@example.com')
    const phone = await signIn('bob@example.com')
    const pool = store.pool()
    const open = await pool.connect()
    await open.query('begin')
    await open.query(`update "user" set role = 'support' where email = 'bob@example.com'`)
    // The phone's sign-out waits for the role change to commit before it writes its entry, so ids commit in order;
    // the laptop's token, issued meanwhile, reads the old role.
    const signedOut = request('/api/auth/sign-out', { cookie: phone, body: {} })
    const token = await tokenOf(laptop)
    expect(await call(token)).toMatchObject({ user: { roles: ['sales'] } })
    expect(await Promise.race([signedOut.then(() => 'signed out'), new Promise((resolve) => setTimeout(() => resolve('waiting'), 300))])).toBe('waiting')
    await open.query('commit')
    open.release()
    expect((await signedOut).status).toBe(200)
    await refusedSoon(token)
    expect(await call(await tokenOf(laptop))).toMatchObject({ user: { roles: ['support'] } })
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

  it("follow a member's changed membership, and keep the entries only for a day", async () => {
    const { store, auth, signIn, tokenOf, call } = await serve({ organizations: { create: 'everyone', default: { id: 'main', name: 'Main', slug: 'main' } } })
    await createOrganization(auth, { name: 'Acme', slug: 'acme', owner: 'bob@example.com' })
    const token = await tokenOf(await signIn('bob@example.com'))
    await call(token)
    const count = async () => Number((await sql<{ count: string }>`select count(*) from token_revocation`.execute(store.db)).rows[0]!.count)
    // One entry for Bob, though the changed row names him both before and after.
    const unchanged = await count()
    await store.exec(`update member set role = 'admin' where user_id = (select id from "user" where email = 'bob@example.com')`)
    expect(await count()).toBe(unchanged + 1)
    // The token then gets the store check, which answers the organization role as it is now.
    await vi.waitFor(() => expect(call(token)).resolves.toMatchObject({ organization: { role: 'admin' } }), { timeout: 5000, interval: 200 })
    const before = await count()
    await store.exec(`update token_revocation set revoked_at = revoked_at - interval '2 days'`)
    await store.exec(`delete from member`)
    expect(await count()).toBeLessThan(before)
  })
})

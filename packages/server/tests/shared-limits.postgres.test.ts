import { createHash } from 'node:crypto'
import { Kysely, PostgresDialect } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { createAuth, type CreateAuthOptions } from '../src/better-auth/create-auth'
import { createUser } from '../src/better-auth/users'
import { createLimiter } from '../src/limits/limiter'
import { openPostgresDatabase, postgresTemplateReady, type PostgresDatabase } from '../../../test-support/postgres-database'

// Several processes serving one app on one database count the same rate limits: two auth instances here, each with a
// pool of its own as two processes would have. Takes sent at once lock one row, which a recording cannot replay.
vi.setConfig({ testTimeout: 60_000 })

const ready = await postgresTemplateReady('auth')

const origin = 'http://localhost:5173'
const password = 'correct horse battery'

// An auth instance on its own pool of `store`, as one serving process has.
const instance = (store: PostgresDatabase) => {
  const options: CreateAuthOptions = { database: { dialect: new PostgresDialect({ pool: store.pool({ max: 5 }) }), type: 'postgres' }, baseURL: origin, secret: 'test-secret-test-secret-test-secret-1234', mailer: false }
  const auth = createAuth(options)
  const request = (path: string, { client, cookie, body }: { client: string; cookie?: string; body: unknown }) =>
    auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': client, ...(cookie && { cookie }) },
        body: JSON.stringify(body),
      }),
    )
  return { auth, request }
}

const twoInstances = async () => {
  const store = await openPostgresDatabase('auth')
  const [a, b] = [instance(store), instance(store)]
  await createUser(a.auth, { email: 'ana@example.com', password })
  return { store, a, b }
}

describe.runIf(ready)('the rate limits of two instances on one database', () => {
  it('refuse every sign-in after the first five of one client, sent at once to either instance', async () => {
    const { store, a, b } = await twoInstances()
    const tries = Array.from({ length: 10 }, (_, at) => (at % 2 === 0 ? a : b).request('/sign-in/email', { client: '198.51.100.7', body: { email: 'ana@example.com', password: 'wrong password' } }))
    const statuses = (await Promise.all(tries)).map((response) => response.status)
    expect(statuses.filter((status) => status === 401)).toHaveLength(5)
    expect(statuses.filter((status) => status === 429)).toHaveLength(5)
    // Counted in the database both instances share, not in this process's memory, which two processes would not share;
    // an instance that saw the window refuse a take refuses the next ones without counting them.
    const key = createHash('sha256').update('auth|198.51.100.7|/sign-in/email').digest()
    const { rows } = await store.pool().query<{ count: number }>('select "count" from limits.takes where "key" = $1', [key])
    expect(rows[0]!.count).toBeGreaterThan(5)
    // Another client still signs in, through either instance.
    expect((await b.request('/sign-in/email', { client: '198.51.100.8', body: { email: 'ana@example.com', password } })).status).toBe(200)
  })

  it('refuse the sixth current-password check of an account through the other instance', async () => {
    const { a, b } = await twoInstances()
    const signedIn = await a.request('/sign-in/email', { client: '198.51.100.9', body: { email: 'ana@example.com', password } })
    const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
    for (let check = 0; check < 5; check++) expect((await a.request('/verify-password', { client: '198.51.100.9', cookie, body: { password } })).status).toBe(200)
    const sixth = await b.request('/verify-password', { client: '198.51.100.10', cookie, body: { password } })
    expect(sixth.status).toBe(429)
    expect(await sixth.json()).toMatchObject({ code: 'TOO_MANY_PASSWORD_CHECKS' })
    expect(Number(sixth.headers.get('x-retry-after'))).toBeGreaterThan(0)
  })

  it('let exactly the max of a burst of one key through one process, all of it counted', async () => {
    const store = await openPostgresDatabase('auth')
    const limiter = createLimiter(() => new Kysely<any>({ dialect: new PostgresDialect({ pool: store.pool({ max: 10 }) }) }))
    const waits = await Promise.all(Array.from({ length: 50 }, () => limiter.take('auth|203.0.113.9|/sign-in/email', { window: 60, max: 10 })))
    expect(waits.filter((wait) => wait === 0)).toHaveLength(10)
    const { rows } = await store.pool().query<{ count: number }>('select "count" from limits.takes')
    expect(rows).toEqual([{ count: 50 }])
  })

  it('let exactly the max of takes sent at once through two pools, and open a new window once it ended', async () => {
    const store = await openPostgresDatabase('auth')
    let now = Date.now()
    const limiters = [0, 1].map(() => createLimiter(() => new Kysely<any>({ dialect: new PostgresDialect({ pool: store.pool({ max: 10 }) }) }), { now: () => now }))
    const rule = { window: 1, max: 10 }
    const waits = await Promise.all(Array.from({ length: 20 }, (_, at) => limiters[at % 2]!.take('forms|contact|203.0.113.7', rule)))
    expect(waits.filter((wait) => wait === 0)).toHaveLength(10)
    expect(waits.filter((wait) => wait === 1)).toHaveLength(10)
    expect(await limiters[1]!.spent('forms|contact|203.0.113.7', rule)).toBe(1)
    now += 1000
    expect(await limiters[0]!.take('forms|contact|203.0.113.7', rule)).toBe(0)
    const { rows } = await store.pool().query<{ count: number }>('select "count" from limits.takes')
    expect(rows).toEqual([{ count: 1 }])
  })
})

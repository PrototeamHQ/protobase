import { sql } from 'kysely'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth } from '../src/better-auth/create-auth'
import { endedIdentifier } from '../src/better-auth/ended-sids'
import { backchannelLogoutEvent, logoutTokenType } from '../src/better-auth/logout-token'
import { createUser } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { startFakeOidcProvider } from './support/fake-oidc-provider'
import { client, cookiesOf, issuer, octo, origin, password } from './support/platform-sign-in-app'
import { authenticatorCode } from './support/vault-app'

// Real Postgres, as a token sign-in and a back-channel logout of the same provider session race on two connections.
const ready = await postgresTemplateReady('auth')

afterEach(() => {
  vi.unstubAllGlobals()
})

const sid = 'phone-at-provider'

const serve = async () => {
  const platform = await startFakeOidcProvider({ issuer, client })
  const store = await openPostgresDatabase('auth')
  const auth = createAuth({
    database: { dialect: store.dialect, type: 'postgres' },
    baseURL: origin,
    secret: 'test-secret-test-secret-test-secret-1234',
    mailer: false,
    operator: false,
    signInProviders: [{ issuer, ...client, provider: 'github', tokenSignIn: true }],
  })
  await createUser(auth, { email: 'octo@example.com', password, role: 'user' })
  const app = createAdmin({ resources: [], db: store.db, authenticate: betterAuthAuthenticator({ auth }), auth })
  const post = (path: string, body: unknown, cookie?: string) =>
    app.request(`${origin}/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...(cookie && { cookie }) }, body: JSON.stringify(body) })
  const turnOnSecondStep = async () => {
    const cookie = cookiesOf(await post('/sign-in/email', { email: 'octo@example.com', password })).join('; ')
    const { totpURI } = (await (await post('/two-factor/enable', { password }, cookie)).json()) as { totpURI: string }
    expect((await post('/two-factor/verify-totp', { code: authenticatorCode(totpURI) }, cookie)).status).toBe(200)
  }
  const signIn = async () =>
    app.request(`${origin}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ provider: 'github', idToken: { token: await platform.idToken(octo({ sid, jti: 'sign-in' })) } }),
    })
  const logout = async () => {
    const token = await platform.idToken({ sub: '4242', sid, jti: 'logout', events: { [backchannelLogoutEvent]: {} } }, { lifetime: '2m', typ: logoutTokenType })
    return app.request(`${origin}/api/auth/backchannel-logout`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ logout_token: token }).toString() })
  }
  // Another connection holds the provider session, as a logout or sign-in in the middle of its transaction would.
  const key = endedIdentifier('github', sid)
  const holder = await store.pool({ max: 1 }).connect()
  let holding = false
  // A failed test still ends the hold, so the requests waiting behind it finish and the clone can be dropped.
  onTestFinished(async () => {
    if (holding) await holder.query('rollback')
    holder.release()
  })
  const hold = async () => {
    await holder.query('begin')
    holding = true
    await holder.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [key])
  }
  const release = async () => {
    holding = false
    await holder.query('commit')
  }
  // Waits, for at most five seconds, until `count` requests wait for this provider session in this database; fails at
  // once if one of the in-flight requests settled without reaching the lock.
  const waiting = async (count: number, ...requests: Promise<Response>[]) => {
    let settled: { response?: Response; error?: unknown } | undefined
    for (const request of requests) {
      request.then(
        (response) => (settled ??= { response }),
        (error) => (settled ??= { error }),
      )
    }
    for (let tries = 0; tries < 250; tries++) {
      if (settled) {
        if ('error' in settled) throw settled.error
        const response = settled.response!
        throw new Error(`request finished before waiting for the provider session (${response.status}): ${await response.clone().text()}`)
      }
      const { rows } = await sql<{ n: string }>`
        select count(*) as n from pg_locks
        where locktype = 'advisory' and not granted and objsubid = 1
          and database = (select oid from pg_database where datname = current_database())
          and ((classid::bigint << 32) | objid::bigint) = hashtextextended(${key}, 0)`.execute(store.db)
      if (Number(rows[0]!.n) >= count) return
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error(`fewer than ${count} requests waited for the provider session`)
  }
  const liveSessions = async () => (await store.db.selectFrom('session').select('id').where('sign_in_provider', '=', 'github').execute()).length
  const allSessions = async () => (await store.db.selectFrom('session').select('id').execute()).length
  const challenges = async () => (await store.db.selectFrom('verification').select('id').where('identifier', 'like', '2fa-%').execute()).length
  return { turnOnSecondStep, signIn, logout, hold, release, waiting, liveSessions, allSessions, challenges }
}

describe.skipIf(!ready)('a token sign-in and a back-channel logout of the same provider session at once', () => {
  it('ends the session when the logout commits after the sign-in checked the sid but before it recorded it', async () => {
    const { signIn, logout, hold, release, waiting, allSessions } = await serve()
    const before = await allSessions()
    await hold()
    const signingIn = signIn()
    await waiting(1, signingIn)
    const loggingOut = logout()
    await waiting(2, signingIn, loggingOut)
    // The sign-in passed its first check and waits to record the sid; the logout waits behind it on the lock order
    // Postgres grants: the held lock goes first to the sign-in, which records the sid, then the logout ends it.
    await release()
    const [signedIn, loggedOut] = await Promise.all([signingIn, loggingOut])
    expect(loggedOut.status).toBe(200)
    expect(signedIn.status).toBe(200)
    expect(await allSessions()).toBe(before)
  })

  it('refuses the sign-in when the logout committed while it waited to record the sid', async () => {
    const { signIn, logout, hold, release, waiting, liveSessions, allSessions } = await serve()
    const before = await allSessions()
    await hold()
    const loggingOut = logout()
    await waiting(1, loggingOut)
    const signingIn = signIn()
    await waiting(2, loggingOut, signingIn)
    // The logout goes first and finds no session recording the sid; the sign-in then sees it ended.
    await release()
    expect((await loggingOut).status).toBe(200)
    const refused = await signingIn
    expect(refused.status).toBe(401)
    expect(await refused.json()).toMatchObject({ code: 'PROVIDER_SESSION_ENDED' })
    expect(await liveSessions()).toBe(0)
    expect(await allSessions()).toBe(before)
  })

  it('refuses the sign-in, and its second step, when the logout committed while it waited to note the step', async () => {
    const { turnOnSecondStep, signIn, logout, hold, release, waiting, challenges } = await serve()
    await turnOnSecondStep()
    await hold()
    const loggingOut = logout()
    await waiting(1, loggingOut)
    const signingIn = signIn()
    await waiting(2, loggingOut, signingIn)
    // The logout goes first; the sign-in, waiting to note its second step, then sees the provider session ended.
    await release()
    expect((await loggingOut).status).toBe(200)
    const refused = await signingIn
    expect(refused.status).toBe(401)
    expect(await refused.json()).toMatchObject({ code: 'PROVIDER_SESSION_ENDED' })
    expect(await challenges()).toBe(0)
  })
})

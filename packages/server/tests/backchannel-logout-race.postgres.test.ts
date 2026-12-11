import { afterEach, describe, expect, it, vi } from 'vitest'
import { betterAuthAuthenticator } from '../src/better-auth/authenticator'
import { createAuth } from '../src/better-auth/create-auth'
import { endedIdentifier } from '../src/better-auth/ended-sids'
import { backchannelLogoutEvent, logoutTokenType } from '../src/better-auth/logout-token'
import { createUser } from '../src/better-auth/users'
import { createAdmin } from '../src/create-admin'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { startFakeOidcProvider } from './support/fake-oidc-provider'
import { client, issuer, octo, origin, password } from './support/platform-sign-in-app'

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
  const holder = await store.pool({ max: 1 }).connect()
  const hold = async () => {
    await holder.query('begin')
    await holder.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [endedIdentifier('github', sid)])
  }
  const release = async () => {
    await holder.query('commit')
    holder.release()
  }
  const waiting = async (count: number) => {
    for (;;) {
      const rows = await store.db.selectFrom('pg_locks').select((eb) => eb.fn.countAll<string>().as('n')).where('locktype', '=', 'advisory').where('granted', '=', false).execute()
      if (Number(rows[0]!.n) >= count) return
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }
  const liveSessions = async () => (await store.db.selectFrom('session').select('id').where('sign_in_provider', '=', 'github').execute()).length
  const allSessions = async () => (await store.db.selectFrom('session').select('id').execute()).length
  return { signIn, logout, hold, release, waiting, liveSessions, allSessions }
}

describe.skipIf(!ready)('a token sign-in and a back-channel logout of the same provider session at once', () => {
  it('ends the session when the logout commits after the sign-in checked the sid but before it recorded it', async () => {
    const { signIn, logout, hold, release, waiting, allSessions } = await serve()
    const before = await allSessions()
    await hold()
    const signingIn = signIn()
    await waiting(1)
    const loggingOut = logout()
    await waiting(2)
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
    await waiting(1)
    const signingIn = signIn()
    await waiting(2)
    // The logout goes first and finds no session recording the sid; the sign-in then sees it ended.
    await release()
    expect((await loggingOut).status).toBe(200)
    const refused = await signingIn
    expect(refused.status).toBe(401)
    expect(await refused.json()).toMatchObject({ code: 'PROVIDER_SESSION_ENDED' })
    expect(await liveSessions()).toBe(0)
    expect(await allSessions()).toBe(before)
  })
})

import { Kysely } from 'kysely'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { backchannelLogoutEvent, logoutTokenType } from '../src/better-auth/logout-token'
import { createUser } from '../src/better-auth/users'
import { client, cookiesOf, issuer, octo, password, servePlatformApp, type PlatformApp } from './support/platform-sign-in-app'
import { authenticatorCode } from './support/vault-app'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// Back-channel logout: the provider whose tokens sign in here posts a logout token when one of its sessions ends, and
// every session here that began in that session ends.

let shared: SnapshotDb
let appDb: Kysely<any>
beforeAll(async () => {
  shared = await openSnapshotDb('auth')
  appDb = new Kysely<any>({ dialect: shared.dialect })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

let tokens = 0
const logout = (changes: Record<string, unknown> = {}) => ({ sub: '4242', sid: 'phone-at-provider', events: { [backchannelLogoutEvent]: {} }, jti: `logout-${++tokens}`, ...changes })

const serve = async (options: PlatformApp = {}) => {
  const app = await servePlatformApp(shared, appDb, { tokenSignIn: true, ...options })
  await createUser(app.auth, { email: 'octo@example.com', password, role: 'user' })
  const tokenSignIn = async (sid = 'phone-at-provider', provider = 'github') => {
    const answer = await app.request('/sign-in/social', { body: { provider, idToken: { token: await app.platform.idToken(octo({ jti: `sign-in-${++tokens}`, sid })) } } })
    return { answer, cookie: cookiesOf(answer).join('; ') }
  }
  const logoutToken = (claims: Record<string, unknown> = logout(), twist: Parameters<typeof app.platform.idToken>[1] = {}) => app.platform.idToken(claims, { lifetime: '2m', typ: logoutTokenType, ...twist })
  const postLogout = async (token: string) => app.postForm('/backchannel-logout', { logout_token: token })
  const signedIn = async (cookie: string) => (await app.request('/get-session', { cookie })).json()
  return { ...app, tokenSignIn, logoutToken, postLogout, signedIn }
}

describe('back-channel logout', () => {
  it("ends every session of the provider's session, and only those", async () => {
    const { tokenSignIn, logoutToken, postLogout, signedIn } = await serve()
    const phone = await tokenSignIn()
    const again = await tokenSignIn()
    const other = await tokenSignIn('another-phone')
    const answer = await postLogout(await logoutToken())
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(await signedIn(phone.cookie)).toBeNull()
    expect(await signedIn(again.cookie)).toBeNull()
    expect(await signedIn(other.cookie)).toMatchObject({ user: { email: 'octo@example.com' } })
  })

  it('refuses, for a while, a sign-in token of the session it ended', async () => {
    const { tokenSignIn, logoutToken, postLogout } = await serve()
    expect((await postLogout(await logoutToken())).status).toBe(200)
    const refused = (await tokenSignIn()).answer
    expect(refused.status).toBe(401)
    expect(await refused.json()).toMatchObject({ code: 'PROVIDER_SESSION_ENDED' })
    expect((await tokenSignIn('another-phone')).answer.status).toBe(200)
  })

  it('takes a logout token once', async () => {
    const { tokenSignIn, logoutToken, postLogout, signedIn } = await serve()
    const claims = logout()
    expect((await postLogout(await logoutToken(claims))).status).toBe(200)
    const later = await tokenSignIn('another-phone')
    // The same jti again, even for another session, ends nothing.
    const replayed = await postLogout(await logoutToken({ ...claims, sid: 'another-phone' }))
    expect(replayed.status).toBe(400)
    expect(await signedIn(later.cookie)).toMatchObject({ user: { email: 'octo@example.com' } })
  })

  it('refuses an ID token, a token without the event, sid or jti, one for another app, living too long, or signed by another, and ends nothing', async () => {
    const { tokenSignIn, logoutToken, postLogout, signedIn, platform } = await serve()
    const phone = await tokenSignIn()
    const refused = [
      await platform.idToken(octo({ sid: 'phone-at-provider', jti: 'id-token' })),
      await logoutToken({ ...logout(), email: 'octo@example.com' }),
      await logoutToken(logout({ events: {} })),
      await logoutToken(logout({ sid: undefined })),
      await logoutToken(logout({ jti: undefined })),
      await logoutToken(logout({ nonce: 'n' })),
      await logoutToken(logout(), { typ: 'JWT' }),
      await logoutToken(logout(), { audience: 'other.example.com' }),
      await logoutToken(logout(), { lifetime: '10m' }),
      await logoutToken(logout(), { foreignKey: true }),
      await logoutToken(logout(), { issuer: 'https://evil.example' }),
      'not-a-token',
    ]
    for (const token of refused) {
      const answer = await postLogout(token)
      expect(answer.status, token).toBe(400)
      expect(await answer.json()).toMatchObject({ error: 'invalid_request' })
    }
    expect(await signedIn(phone.cookie)).toMatchObject({ user: { email: 'octo@example.com' } })
  })
})

describe('back-channel logout and the second step', () => {
  it('refuses a sign-in that waited for its second step while the provider signed its session out', async () => {
    const { request, signIn, tokenSignIn, logoutToken, postLogout } = await serve()
    const cookie = await signIn('octo@example.com')
    const { totpURI } = (await (await request('/two-factor/enable', { cookie, body: { password } })).json()) as { totpURI: string }
    expect((await request('/two-factor/verify-totp', { cookie, body: { code: authenticatorCode(totpURI) } })).status).toBe(200)
    const pending = (await tokenSignIn()).cookie
    expect((await postLogout(await logoutToken())).status).toBe(200)
    const refused = await request('/two-factor/verify-totp', { cookie: pending, body: { code: authenticatorCode(totpURI) } })
    expect(refused.status).toBe(401)
    expect(await refused.json()).toMatchObject({ code: 'PROVIDER_SESSION_ENDED' })
    expect((await request('/token', { cookie: cookiesOf(refused).join('; ') })).status).toBe(401)
  })
})

describe('providers that share an issuer and a client id', () => {
  it("end each one's sessions in the provider's session", async () => {
    const { tokenSignIn, logoutToken, postLogout, signedIn } = await serve({ more: [{ issuer, ...client, provider: 'github-again', tokenSignIn: true }] })
    const first = await tokenSignIn()
    const second = await tokenSignIn('phone-at-provider', 'github-again')
    expect(second.answer.status).toBe(200)
    expect((await postLogout(await logoutToken())).status).toBe(200)
    expect(await signedIn(first.cookie)).toBeNull()
    expect(await signedIn(second.cookie)).toBeNull()
  })
})

describe('without token sign-in', () => {
  it('has no back-channel logout', async () => {
    const { logoutToken, postLogout } = await serve({ tokenSignIn: false })
    expect((await postLogout(await logoutToken())).status).toBe(404)
  })
})

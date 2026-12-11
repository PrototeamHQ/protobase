import { Kysely } from 'kysely'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { logout, serveBackchannelLogoutApp } from './support/backchannel-logout-app'
import { octo, type PlatformApp } from './support/platform-sign-in-app'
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

const serve = (options: PlatformApp = {}) => serveBackchannelLogoutApp(shared, appDb, options)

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

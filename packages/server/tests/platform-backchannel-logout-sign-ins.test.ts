import { Kysely } from 'kysely'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { serveBackchannelLogoutApp } from './support/backchannel-logout-app'
import { client, cookiesOf, issuer, password, type PlatformApp } from './support/platform-sign-in-app'
import { authenticatorCode } from './support/vault-app'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// Back-channel logout of a sign-in that waits for its second step, and of providers that share an issuer.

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

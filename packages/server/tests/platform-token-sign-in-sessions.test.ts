import { Kysely } from 'kysely'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createUser } from '../src/better-auth/users'
import { cookiesOf, octo, password, servePlatformApp } from './support/platform-sign-in-app'
import { authenticatorCode } from './support/vault-app'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// What a session that a token sign-in began records of it: the provider, the token's sid and the device's name.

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
const claims = (changes: Record<string, unknown> = {}) => octo({ jti: `token-${++tokens}`, ...changes })

const serve = async () => {
  const app = await servePlatformApp(shared, appDb, { tokenSignIn: true })
  const tokenSignIn = async (changes?: Record<string, unknown>) => app.request('/sign-in/social', { body: { provider: 'github', idToken: { token: await app.platform.idToken(claims(changes)) } } })
  return { ...app, tokenSignIn }
}

describe('a token sign-in\'s session', () => {
  it("records the provider, the token's sid and the device's name on the session, which lists them but the sid", async () => {
    const { auth, store, request, tokenSignIn } = await serve()
    await createUser(auth, { email: 'octo@example.com', password, role: 'user' })
    const cookie = cookiesOf(await tokenSignIn({ sid: 'phone-at-provider', device_name: " Sanne's phone " })).join('; ')
    expect((await store.query(`select sign_in_provider, sign_in_sid, device_name from session where sign_in_provider is not null`)).rows).toEqual([
      { sign_in_provider: 'github', sign_in_sid: 'phone-at-provider', device_name: "Sanne's phone" },
    ])
    const [listed] = (await (await request('/list-sessions', { cookie })).json()) as Record<string, unknown>[]
    expect(listed).toMatchObject({ signInProvider: 'github', deviceName: "Sanne's phone" })
    expect(listed).not.toHaveProperty('signInSid')
  })

  it('records the provider alone for a token without a sid or a device name', async () => {
    const { auth, store, tokenSignIn } = await serve()
    await createUser(auth, { email: 'octo@example.com', password, role: 'user' })
    expect((await tokenSignIn()).status).toBe(200)
    expect((await store.query(`select sign_in_provider, sign_in_sid, device_name from session where sign_in_provider is not null`)).rows).toEqual([
      { sign_in_provider: 'github', sign_in_sid: null, device_name: null },
    ])
  })

  it('records the sign-in on the session the second step starts', async () => {
    const { auth, store, request, signIn, tokenSignIn } = await serve()
    await createUser(auth, { email: 'octo@example.com', password, role: 'user' })
    const cookie = await signIn('octo@example.com')
    const { totpURI } = (await (await request('/two-factor/enable', { cookie, body: { password } })).json()) as { totpURI: string }
    expect((await request('/two-factor/verify-totp', { cookie, body: { code: authenticatorCode(totpURI) } })).status).toBe(200)

    const pending = cookiesOf(await tokenSignIn({ sid: 'phone-at-provider', device_name: "Sanne's phone" })).join('; ')
    expect((await request('/two-factor/verify-totp', { cookie: pending, body: { code: authenticatorCode(totpURI) } })).status).toBe(200)
    expect((await store.query(`select sign_in_provider, sign_in_sid, device_name from session where sign_in_provider is not null`)).rows).toEqual([
      { sign_in_provider: 'github', sign_in_sid: 'phone-at-provider', device_name: "Sanne's phone" },
    ])
  })
})

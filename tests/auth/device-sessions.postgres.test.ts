import { describe, expect, it } from 'vitest'
import { createAuthSession } from '@protobase/client'
import { createAdmin, createUser } from '@protobase/server'
import { betterAuthAuthenticator, createAuth } from '@protobase/server/internal'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'
import { expectNoneOf, expectNoSessionToken } from '../../packages/server/tests/support/session-token'
import { email, origin, secret } from './host-token-support'
import '../../test-support/load-server'

// The client requests the current session and the device list concurrently.
describe.skipIf(!(await postgresTemplateReady('auth')))('the signed-in account’s devices', () => {
  it('uses the token-free device list to sign out one other browser of the same account', async () => {
    const database = await openPostgresDatabase('auth')
    const auth = createAuth({ database: { dialect: database.dialect, type: 'postgres' }, baseURL: origin, secret, mailer: false })
    const password = 'correct horse battery'
    const other = 'other@example.com'
    await createUser(auth, { email, password })
    await createUser(auth, { email: other, password })
    const app = await createAdmin({ auth, authenticate: betterAuthAuthenticator({ auth }), db: database.db, resources: [] })
    const tokens: string[] = []
    const browser = async (email: string) => {
      const signedIn = await app.request(`${origin}/api/auth/sign-in/email`, {
        method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
      })
      expect(signedIn.status).toBe(200)
      tokens.push(await expectNoSessionToken(signedIn))
      const cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
      const fetch: typeof globalThis.fetch = async (input, init) => {
        const request = new Request(input, init)
        request.headers.set('cookie', cookie)
        request.headers.set('origin', origin)
        const response = await app.request(request)
        await expectNoneOf(response, tokens)
        expect(await response.clone().text()).not.toContain('"token"')
        return response
      }
      const current = async () => (await (await fetch(`${origin}/api/auth/get-session`)).json())?.session.id
      return { account: createAuthSession({ origin, fetch }).account, current, id: await current() as string }
    }
    const here = await browser(email)
    const there = await browser(email)
    const unrelated = await browser(other)
    const devices = await here.account.sessions()
    expect(devices).toHaveLength(2)
    expect(devices.find((row) => row.current)?.token).toBe(here.id)
    const target = devices.find((row) => !row.current)!
    expect(target.token).toBe(there.id)
    await unrelated.account.revokeSession(target.token)
    expect(await there.current()).toBe(there.id)
    await here.account.revokeSession(target.token)
    expect(await there.current()).toBeUndefined()
    expect(await here.current()).toBe(here.id)
    expect(await here.account.sessions()).toMatchObject([{ token: here.id, current: true }])
  })
})

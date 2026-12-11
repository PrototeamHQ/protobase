import type { Kysely } from 'kysely'
import { backchannelLogoutEvent, logoutTokenType } from '../../src/better-auth/logout-token'
import { createUser } from '../../src/better-auth/users'
import type { SnapshotDb } from '../../../../test-support/sql-snapshot'
import { cookiesOf, octo, password, servePlatformApp, type PlatformApp } from './platform-sign-in-app'

// An app whose provider's tokens sign in, and which takes that provider's logout tokens: octo signs in on a phone in
// the provider's session `phone-at-provider`, unless a test names another.

let tokens = 0
/** The claims of a logout token of octo's session at the provider, each with a `jti` of its own. */
export const logout = (changes: Record<string, unknown> = {}) => ({ sub: '4242', sid: 'phone-at-provider', events: { [backchannelLogoutEvent]: {} }, jti: `logout-${++tokens}`, ...changes })

export const serveBackchannelLogoutApp = async (shared: SnapshotDb, appDb: Kysely<any>, options: PlatformApp = {}) => {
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

import { decodeJwt } from 'jose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addressSubject, sessionSid } from '../src/better-auth/openid-provider/session-ids'
import { mcpStores, type McpStores } from './support/mcp-app'
import { phoneCallback, serveOpenId } from './support/openid-provider-app'

// The OpenID provider names the person by their address (`subject: 'address'`) and the phone's session here by a `sid`
// of its own for each app, and keeps the name the phone gives itself on that session.

let stores: McpStores
beforeAll(async () => {
  stores = await mcpStores()
})
afterAll(async () => {
  await stores.fixture.db.destroy()
})

const farm = 'https://farm.example.app'

const signedInPhone = async () => {
  const app = await serveOpenId(stores, { openIdProvider: { subject: 'address', audiences: ['https://*.example.app'] } })
  const shop = await app.registerWeb()
  const phone = await app.registerPhone()
  const signIn = () => app.codeFlow(phone, 'ana@example.com', phoneCallback, 'openid email profile offline_access')
  // The provider's session the phone's access token was issued in.
  const phoneSession = async () => {
    const { rows } = await app.store.query<{ session_id: string }>(`select distinct session_id from oauth_access_token where client_id = $1`, [phone.clientId])
    expect(rows).toHaveLength(1)
    return rows[0]!.session_id
  }
  const exchanged = async (accessToken: string, audience: string, form?: Record<string, string>) => {
    const answer = await app.exchange(phone, accessToken, audience, form)
    expect(answer.status, await answer.clone().text()).toBe(200)
    return app.verified(((await answer.json()) as { access_token: string }).access_token, audience)
  }
  return { app, shop, phone, signIn, phoneSession, exchanged }
}

describe('address subjects', () => {
  it("name the person by a hash of their address in every ID token, whatever the sign-in, client or app", async () => {
    const { app, shop, phone, signIn, exchanged } = await signedInPhone()
    const sub = await addressSubject('ana@example.com')
    const tokens = await signIn()
    expect(decodeJwt(tokens.id_token).sub).toBe(sub)
    expect(decodeJwt((await signIn()).id_token).sub).toBe(sub)
    const refreshed = await app.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token!, client_id: phone.clientId })
    expect(refreshed.status, await refreshed.clone().text()).toBe(200)
    expect((await app.verified(((await refreshed.json()) as { id_token: string }).id_token, phone.clientId)).sub).toBe(sub)
    expect(await exchanged(tokens.access_token, shop.clientId)).toMatchObject({ sub, email: 'ana@example.com' })
    expect(await exchanged(tokens.access_token, farm)).toMatchObject({ sub, email: 'ana@example.com' })
  })
})

describe('session ids', () => {
  it("name the phone's session here, the same for one app on every exchange, and another for another app", async () => {
    const { shop, signIn, phoneSession, exchanged } = await signedInPhone()
    const tokens = await signIn()
    const session = await phoneSession()
    const forShop = await exchanged(tokens.access_token, shop.clientId)
    expect(forShop.sid).toBe(await sessionSid(shop.clientId, session))
    expect((await exchanged(tokens.access_token, shop.clientId)).sid).toBe(forShop.sid)
    expect((await exchanged(tokens.access_token, farm)).sid).toBe(await sessionSid(farm, session))
  })
})

describe('the device name', () => {
  it("is kept on the phone's session here, as its last exchange gave it", async () => {
    const { app, shop, signIn, phoneSession, exchanged } = await signedInPhone()
    const tokens = await signIn()
    const session = await phoneSession()
    const deviceName = async () => (await app.store.query<{ device_name: string | null }>(`select device_name from session where id = $1`, [session])).rows[0]!.device_name
    await exchanged(tokens.access_token, shop.clientId)
    expect(await deviceName()).toBeNull()
    expect((await exchanged(tokens.access_token, farm, { device_name: " Ana's phone " })).device_name).toBe("Ana's phone")
    expect(await deviceName()).toBe("Ana's phone")
  })
})

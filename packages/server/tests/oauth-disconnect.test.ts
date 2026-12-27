import { expect, it } from 'vitest'
import { issued, issuer, nothing, openIdProvider, phone, signIn } from './support/issuer-matrix'
import { cimdClientId, resource } from './support/mcp-app'
import { phoneCallback } from './support/openid-provider-app'

it('disconnects existing MCP grants after enabling OpenID without revoking sign-in', async () => {
  const before = await issuer({ openIdProvider: undefined })
  const { cookie, store } = before
  const dynamic = await before.register()
  const connect = async (id: string) => issued(await before.exchange(id, await before.connect(cookie, id, { resource })))
  const original = await connect(dynamic)
  await connect(cimdClientId)
  const unmarked = await before.register()
  await connect(unmarked)
  await store.query('update oauth_client set client_discovery_id = null where client_id = $1', [unmarked])

  const app = await before.restart({ openIdProvider })
  await nothing(await app.refresh(dynamic, original.refresh_token!))
  const { location, verifier } = await app.authorize(cookie, phone.clientId, { scope: signIn, redirect_uri: phoneCallback })
  const code = new URL(location).searchParams.get('code')!
  const identity = await issued(await app.exchange(phone.clientId, { code, verifier }, {}, { redirect_uri: phoneCallback }))

  const check = async (clients: string[]) => {
    const response = await app.request('/api/auth/account/connected-apps', { cookie })
    const { apps } = await response.json() as { apps: { clientId: string; access: unknown[] }[] }
    expect(apps.map((client) => client.clientId).sort()).toEqual(clients.toSorted())
    for (const app of apps) expect(app.access).toEqual([])
    const refresh = await store.query<{ client_id: string }>('select client_id from oauth_refresh_token order by client_id')
    expect(refresh.rows.map((row) => row.client_id).sort()).toEqual([...clients, phone.clientId].sort())
    expect((await store.query('select client_id from oauth_access_token')).rows).toEqual([{ client_id: phone.clientId }])
  }

  await check([dynamic, cimdClientId, unmarked])
  expect((await app.request('/api/auth/account/connected-apps/disconnect', { cookie, body: { clientId: unmarked } })).status).toBe(200)
  await check([dynamic, cimdClientId])
  const disconnect = await app.request('/api/auth/account/connected-apps/disconnect', { cookie, body: { clientId: dynamic } })
  expect(disconnect.status).toBe(200)
  await check([cimdClientId])
  expect((await app.request('/api/auth/revoke-other-sessions', { cookie, body: {} })).status).toBe(200)
  await check([])
  expect(await issued(await app.refresh(phone.clientId, identity.refresh_token!))).toHaveProperty('id_token')
})

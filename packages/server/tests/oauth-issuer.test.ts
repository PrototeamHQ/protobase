import { expect, it } from 'vitest'
import { checkChange, exchange, issued, issuer, nothing, signIn } from './support/issuer-matrix'
import { cimdClientId, origin, resource } from './support/mcp-app'

it('publishes one issuer, with only MCP advertised at the resource', async () => {
  const { request } = await issuer()
  for (const path of ['openid-configuration', 'oauth-authorization-server']) {
    const discovery = await request(`/.well-known/${path}`)
    expect(await discovery.json()).toMatchObject({
      issuer: origin, token_endpoint: `${origin}/api/auth/oauth2/token`, jwks_uri: `${origin}/api/auth/jwks`,
      scopes_supported: expect.arrayContaining(['openid', 'email', 'profile', 'mcp', 'offline_access']),
    })
  }
  expect(await (await request('/.well-known/oauth-protected-resource')).json()).toMatchObject({ resource, scopes_supported: ['mcp'], authorization_servers: [origin] })
  for (const path of ['userinfo', 'introspect', 'create-client', 'get-consents', 'delete-consent']) {
    expect((await request(`/api/auth/oauth2/${path}`, { body: {} })).status).toBe(404)
  }
})

it('allows exchange to a current registered identity only with explicit permission', async () => {
  const app = await issuer()
  const caller = await app.registerOperator()
  const target = await app.registerOperator(false)
  const tokens = await issued(await app.exchange(caller, await app.connect(app.cookie, caller, { scope: signIn })))
  const disconnect = await app.request('/api/auth/account/connected-apps/disconnect', { cookie: app.cookie, body: { clientId: caller } })
  expect(disconnect.status).toBe(200)
  const proof = await issued(await app.token(exchange(caller, tokens.access_token, target)))
  expect(Object.keys(proof).sort()).toEqual(['access_token', 'expires_in', 'issued_token_type', 'token_type'])
  const limited = await issued(await app.exchange(target, await app.connect(app.cookie, target, { scope: 'openid email profile' })))
  expect(limited).not.toHaveProperty('refresh_token')
  await nothing(await app.token(exchange(target, limited.access_token, caller)))
  await nothing(await app.token(exchange(caller, limited.access_token, target)))
  await nothing(await app.token(exchange(caller, tokens.access_token, cimdClientId)))
})

it('refuses outstanding grants with changed kind', () => checkChange('changed kind'))

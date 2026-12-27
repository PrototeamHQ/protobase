import { expect, it } from 'vitest'
import { checkChange, issuer } from './support/issuer-matrix'
import { origin, resource } from './support/mcp-app'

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

it('refuses outstanding grants with changed kind', () => checkChange('changed kind'))

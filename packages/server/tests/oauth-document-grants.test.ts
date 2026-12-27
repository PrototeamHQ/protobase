import { expect, it } from 'vitest'
import { cimdClientId, resource } from './support/mcp-app'
import { checkGrants, issued, issuer } from './support/issuer-matrix'

it('limits a document MCP client at a shared issuer', () => checkGrants('document'))

it('issues only access when the person approves MCP without offline access', async () => {
  const app = await issuer()
  const { location, verifier } = await app.authorize(app.cookie, cimdClientId, { resource })
  const allowed = await app.request('/api/auth/oauth2/consent', { cookie: app.cookie, body: { oauth_query: app.queryOf(location), accept: true, scope: 'mcp' } })
  expect(allowed.status, await allowed.clone().text()).toBe(200)
  const { url } = await allowed.json() as { url: string }
  const code = new URL(url).searchParams.get('code')!
  const tokens = await issued(await app.exchange(cimdClientId, { code, verifier }))
  expect(tokens).toEqual({ token_type: 'Bearer', access_token: expect.any(String), scope: 'mcp', expires_in: 900, expires_at: expect.any(Number) })
})

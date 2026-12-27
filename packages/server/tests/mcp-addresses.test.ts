import { decodeJwt } from 'jose'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { mcpStores, serveMcp, type McpStores, type Tokens } from './support/mcp-app'
import { dpopProof } from './support/mcp-proof'

let stores: McpStores
beforeAll(async () => { stores = await mcpStores() })
afterAll(async () => { await stores.fixture.db.destroy() })

const issuer = 'https://app.example.com'
const other = 'https://tools.example.com'
const primary = `${issuer}/mcp`
const alternate = `${other}/mcp`
const addresses = [primary, alternate, `${other}/tools`]
const auth = { baseURL: issuer, mcp: { path: '/mcp', additionalUrls: addresses.slice(1) } }
const tokenEndpoint = `${issuer}/api/auth/oauth2/token`

it('discovers and challenges for each address, with one authorization server', async () => {
  const { request } = await serveMcp(stores, { auth: { ...auth, oauth: { api: true } }, existing: await stores.migrated.clone() })
  const headers = { 'x-forwarded-host': 'elsewhere.example', forwarded: 'host=elsewhere.example' }
  for (const address of addresses) {
    const { host, origin, pathname } = new URL(address)
    const metadata = `${origin}/.well-known/oauth-protected-resource${pathname}`
    const missing = await request(address, { method: 'POST', headers: { host, ...headers } })
    expect(missing.status).toBe(401)
    expect(missing.headers.get('www-authenticate')).toContain(`resource_metadata="${metadata}"`)
    const document = await request(metadata, { headers })
    expect(document.headers.get('access-control-allow-origin')).toBe('*')
    expect(await document.json()).toMatchObject({ resource: address, authorization_servers: [issuer], scopes_supported: ['mcp'] })
    expect((await request(`${origin}/.well-known/oauth-protected-resource`)).status).toBe(origin === issuer ? 200 : 404)
  }
  const apiMetadata = '/.well-known/oauth-protected-resource/api'
  expect(await (await request(issuer + apiMetadata)).json()).toMatchObject({ resource: `${issuer}/api`, authorization_servers: [issuer], scopes_supported: ['api'] })
  expect((await request(other + apiMetadata)).status).toBe(404)
  const missingApi = await request('/api/v1/organizations')
  expect(missingApi.status).toBe(401)
  expect(missingApi.headers.get('www-authenticate')).toBe(`Bearer scope="api", resource_metadata="${issuer}${apiMetadata}"`)
  for (const path of ['/tools', '/.well-known/oauth-protected-resource/tools']) {
    expect((await request(`https://unknown.example${path}`, { headers: { host: 'tools.example.com', 'x-forwarded-host': 'tools.example.com' } })).status).toBe(404)
  }
})

it('binds each grant and proof to just one address through refresh and disconnect', async () => {
  const { request, register, signIn, authorize, connect, exchange, refresh } = await serveMcp(stores, { auth })
  const cookie = await signIn('ana@example.com')
  const client = await register()
  const call = async (target: string, token: string, proofFor = target) => request(target, {
    body: { jsonrpc: '2.0', id: 1, method: 'ping' },
    headers: { host: new URL(target).host, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', authorization: `DPoP ${token}`, dpop: await dpopProof(proofFor, token) },
  })
  for (const resource of [undefined, 'https://unknown.example/tools']) {
    const { location } = await authorize(cookie, client, { resource })
    expect(new URL(location, issuer).searchParams.get('error')).toBe('invalid_target')
  }
  const code = await connect(cookie, client, { resource: primary })
  const switched = await exchange(client, code, {}, { resource: alternate })
  expect(switched.status).toBe(400)
  expect(await switched.json()).toMatchObject({ error: 'invalid_target' })
  const issued = new Map<string, string>()
  for (const resource of addresses) {
    const response = await exchange(client, await connect(cookie, client, { resource }), { dpop: await dpopProof(tokenEndpoint) })
    expect(response.status, await response.clone().text()).toBe(200)
    const tokens = await response.json() as Tokens
    expect(decodeJwt(tokens.access_token)).toMatchObject({ aud: resource, iss: issuer, standing: 'grant', scope: 'mcp offline_access' })
    for (const target of addresses) {
      expect((await call(target, tokens.access_token)).status, `${resource} at ${target}`).toBe(target === resource ? 200 : 401)
      if (target !== resource) expect((await call(resource, tokens.access_token, target)).status).toBe(401)
    }
    issued.set(resource, tokens.access_token)
    if (resource !== alternate) continue
    const change = await refresh(client, tokens.refresh_token!, { dpop: await dpopProof(tokenEndpoint) }, { resource: primary })
    expect(change.status).toBe(400)
    expect(await change.json()).toMatchObject({ error: 'invalid_target' })
    const refreshed = await refresh(client, tokens.refresh_token!, { dpop: await dpopProof(tokenEndpoint) })
    expect(refreshed.status, await refreshed.clone().text()).toBe(200)
    const token = (await refreshed.json() as Tokens).access_token
    expect(decodeJwt(token)).toMatchObject({ aud: resource, standing: 'grant', scope: 'mcp offline_access' })
    expect((await call(resource, token)).status).toBe(200)
    issued.set(resource, token)
  }
  expect((await request('/api/auth/account/connected-apps/disconnect', { cookie, body: { clientId: client } })).status).toBe(200)
  for (const [resource, token] of issued) expect((await call(resource, token)).status).toBe(401)
})

it.each([false, true])('keeps API CORS below /api and skips it only at MCP addresses (additional host: %s)', async (multiple) => {
  const from = 'https://client.example.com'
  const mcp = { path: '/api', additionalUrls: multiple ? [`${other}/tools`] : [] }
  const { request } = await serveMcp(stores, { auth: { baseURL: issuer, mcp }, admin: { cors: [from] }, existing: await stores.migrated.clone() })
  const preflight = { from, method: 'OPTIONS', headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'dpop' } }
  for (const host of [issuer, other]) {
    const api = `${host}/api/v1/widgets`
    expect((await request(api, { from })).headers.get('access-control-allow-origin')).toBe(from)
    expect((await request(api, preflight)).headers.get('access-control-allow-origin')).toBe(from)
    const endpoint = await request(`${host}/api`, preflight)
    expect(endpoint.headers.get('access-control-allow-origin')).toBe(multiple && host !== issuer ? from : '*')
  }
  if (multiple) expect((await request(`${other}/tools`, preflight)).headers.get('access-control-allow-origin')).toBe('*')
})

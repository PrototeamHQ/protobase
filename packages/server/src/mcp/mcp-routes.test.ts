import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { resolveMcp } from '../better-auth/mcp/mcp-plugins'
import { configuredMcpRoutes, mcpRoutes } from './mcp-routes'

const app = new Hono()
mcpRoutes(app, { path: '/api/mcp', handler: async (request) => Response.json({ method: request.method }) })

describe('mcpRoutes', () => {
  it('answers a preflight from any origin with the headers it asks for', async () => {
    const response = await app.request('/api/mcp', { method: 'OPTIONS', headers: { origin: 'https://client.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, mcp-protocol-version' } })
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.get('access-control-allow-headers')).toBe('authorization,mcp-protocol-version')
  })

  it('sends a request to the handler, exposing the challenge header', async () => {
    const response = await app.request('/api/mcp', { method: 'POST', headers: { origin: 'https://client.example' } })
    expect(await response.json()).toEqual({ method: 'POST' })
    expect(response.headers.get('access-control-expose-headers')).toContain('www-authenticate')
  })
})

describe('disabled MCP routes', () => {
  const closedMcpRoutes = (app: Hono, path: string) => configuredMcpRoutes(app, { ...resolveMcp('https://app.example.com', { path }), scope: 'mcp' })
  const methods = ['POST', 'GET', 'DELETE', 'OPTIONS', 'HEAD']
  const paths = ['/api/mcp', '/api/mcp/', '/api/mcp/x']

  it('answers 404 at the path and under it to every method, before the system endpoints\' token check', async () => {
    const closed = new Hono()
    closedMcpRoutes(closed, '/api/mcp')
    closed.use('/api/*', async (c) => c.text('unauthorized', 401))
    for (const method of methods)
      for (const path of paths)
        for (const headers of [{}, { authorization: 'Bearer x' }] as Array<Record<string, string>>) expect((await closed.request(path, { method, headers })).status, `${method} ${path}`).toBe(404)
    expect((await closed.request('/api/other')).status).toBe(401)
  })

  it('answers the 404 itself under a host whose own not-found page is a 200', async () => {
    const admin = new Hono()
    closedMcpRoutes(admin, '/mcp')
    const host = new Hono()
    host.notFound((c) => c.html('<p>the site</p>', 200))
    host.route('/', admin)
    for (const method of ['GET', 'POST', 'OPTIONS'])
      for (const path of ['/mcp', '/mcp/', '/mcp/x']) {
        const response = await host.request(path, { method, headers: { accept: 'text/html' } })
        expect(response.status, `${method} ${path}`).toBe(404)
        expect(response.headers.get('content-type')).not.toContain('html')
      }
  })
})

describe('MCP paths on other hosts', () => {
  const origin = 'https://app.example.com'
  const other = 'https://tools.example.com'
  const mcp = { ...resolveMcp(origin, { additionalUrls: [`${other}/tools`] }), scope: 'mcp' }

  it.each([false, true])('matches the literal encoded path for active and closed routes (multiple addresses: %s)', async (multiple) => {
    const path = '/api/%6Dcp'
    const config = { ...resolveMcp(origin, { path, additionalUrls: multiple ? [`${other}/tools`] : [] }), scope: 'mcp' }
    for (const active of [true, false]) {
      const app = new Hono()
      configuredMcpRoutes(app, config, active ? (resource) => async () => new Response(resource) : undefined)
      app.all('*', (c) => c.text('app'))
      const endpoint = await app.request(origin + path)
      expect(endpoint.status).toBe(active ? 200 : 404)
      if (active) expect(await endpoint.text()).toBe(origin + path)
      expect((await app.request(`${origin}${path}/child`)).status).toBe(active ? 200 : 404)
      for (const suffix of ['', '/child']) expect(await (await app.request(`${origin}/api/mcp${suffix}`)).text()).toBe('app')
    }
  })

  it('leaves the same path on the app to its own routes, including when a host serves MCP itself', async () => {
    for (const active of [true, false]) {
      const app = new Hono()
      configuredMcpRoutes(app, mcp, active ? (resource) => async () => new Response(resource) : undefined)
      app.all('/api/mcp/info', (c) => c.text('primary child'))
      app.all('/tools', (c) => c.text('app'))
      app.all('/tools/info', (c) => c.text('info'))
      expect(await (await app.request(`${origin}/tools`)).text()).toBe('app')
      expect(await (await app.request(`${origin}/tools/info`)).text()).toBe('info')
      expect((await app.request(`${other}/tools`)).status).toBe(active ? 200 : 404)
      expect(await (await app.request(`${other}/tools/info`)).text()).toBe('info')
      if (!active) expect((await app.request(`${origin}/api/mcp/info`)).status).toBe(404)
    }
  })
})

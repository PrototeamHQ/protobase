import type { Env, Hono } from 'hono'
import { cors } from 'hono/cors'
import type { AdminAuth } from '../better-auth/create-auth'

const open = cors({ origin: '*', exposeHeaders: ['www-authenticate', 'mcp-session-id'] })

export type McpRoutesInput = {
  path: string
  handler: (request: Request) => Promise<Response>
}

/**
 * Serves the MCP endpoint at `path`, callable from any origin: a client in a browser sends its token, never cookies.
 * A preflight gets back the headers it asks for, such as `authorization`, `dpop` and `mcp-protocol-version`.
 */
export const mcpRoutes = <E extends Env>(app: Hono<E>, { path, handler }: McpRoutesInput) => {
  app.use(path, open)
  app.all(path, (c) => handler(c.req.raw))
}

/**
 * Answers 404 at `path` and under it, to every method and before any token check, where the host serves its own MCP
 * endpoint in front of this app. It answers itself rather than through `c.notFound()`, which a host mounting this app
 * would answer with its own page.
 */
export const closedMcpRoutes = <E extends Env>(app: Hono<E>, path: string) => {
  app.all(path, (c) => c.text('404 Not Found', 404))
  app.all(`${path}/*`, (c) => c.text('404 Not Found', 404))
}

/** Dispatch by the full address before choosing the verifier, even when two hosts share a path. */
export const configuredMcpRoutes = <E extends Env>(app: Hono<E>, mcp: NonNullable<AdminAuth['mcp']>, build?: (resource: string) => McpRoutesInput['handler']) => {
  if (mcp.resources.length === 1) {
    if (!build) return closedMcpRoutes(app, mcp.path)
    return mcpRoutes(app, { path: mcp.path, handler: build(mcp.resource) })
  }
  if (!build) {
    const addresses = mcp.resources.map((resource) => new URL(resource))
    app.use('*', async (c, next) => {
      const url = new URL(c.req.url)
      const closed = addresses.some(({ host, pathname }) => host === url.host && (url.pathname === pathname || url.pathname.startsWith(`${pathname}/`)))
      return closed ? c.text('404 Not Found', 404) : next()
    })
    return
  }
  const handlers = new Map(mcp.resources.map((resource) => [resource, build(resource)]))
  // Match literal URL paths here. A path supplied as a router pattern could introduce parameters.
  app.use('*', (c, next) => {
    const resource = mcp.endpoint(new URL(c.req.url))
    if (!resource) return next()
    return open(c, async () => { c.res = await handlers.get(resource)!(c.req.raw) })
  })
}

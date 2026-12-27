import type { Env, Hono, HonoRequest } from 'hono'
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

type Mcp = NonNullable<AdminAuth['mcp']>

/** The route that answers this request, for both dispatch and the API's CORS exclusion. */
export const matchMcpRoute = (mcp: Mcp, request: HonoRequest, closed: boolean) => {
  const url = new URL(request.url)
  const single = mcp.resources.length === 1
  if (single && url.pathname === mcp.path) return mcp.resource
  // Only the original endpoint also closes its descendants when a host serves MCP itself.
  if (closed && url.pathname.startsWith(`${mcp.path}/`) && (single || url.host === new URL(mcp.resource).host)) return mcp.resource
  if (!single) return mcp.endpoint(url)
}

/** Match literal addresses before choosing the verifier, even when two hosts share a path. */
export const configuredMcpRoutes = <E extends Env>(app: Hono<E>, mcp: Mcp, build?: (resource: string) => McpRoutesInput['handler']) => {
  const handlers = build && new Map(mcp.resources.map((resource) => [resource, build(resource)]))
  app.use('*', async (c, next) => {
    const resource = matchMcpRoute(mcp, c.req, !handlers)
    if (!resource) return next()
    // Answer here so a host's own not-found page cannot turn a disabled endpoint into a 200.
    if (!handlers) return c.text('404 Not Found', 404)
    return open(c, async () => { c.res = await handlers.get(resource)!(c.req.raw) })
  })
}

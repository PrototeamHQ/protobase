import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider'
import { connectRoute } from '@protobase/schema'
import { mcpAddresses } from './addresses'

/** The path of the app's MCP endpoint, below its origin, unless `mcp.path` names another. */
export const defaultMcpPath = '/api/mcp'

/** The scope an MCP client asks for: acting as the person, with the role and organization they allowed it with. */
export const mcpScope = 'mcp'

/** How long an MCP access token works, in seconds: a ban, a policy or a role change stops a client within it. */
export const mcpAccessTokenSeconds = 15 * 60

export type McpAuthOptions = {
  /** The path of the MCP endpoint on the app's origin, its OAuth resource; default `/api/mcp`. Changing it makes clients connect again. */
  path?: string
  /** Other exact HTTPS URLs that serve the same tools, each with its own OAuth audience. Defaults to none. */
  additionalUrls?: string[]
  /** The connect page's path on the app's origin, where people sign in and allow a client; default `/-/connect`, for a UI at the root. */
  connectPage?: string
  /** Name of the function offering and saving choices on the MCP connect page. Requires `auth.openIdProvider`. Only the app's MCP tools are offered and they must enforce the choice. */
  connectPageSection?: string
  /** Fetches a client's metadata document (a URL client id); default the CIMD plugin's Node transport, which refuses non-public addresses. */
  fetchClientMetadata?: ClientMetadataResourceFetch
}

/** `McpAuthOptions` with the defaults filled in and the resource worked out. */
export type ResolvedMcp = ReturnType<typeof mcpAddresses> & { path: string; connectPage: string; connectPageSection?: string; resource: string; fetchClientMetadata?: ClientMetadataResourceFetch }

/** The OAuth resource of the MCP endpoint: the origin of `baseURL` with `path`. */
export const mcpResource = (baseURL: string, path: string) => `${new URL(baseURL).origin}${path}`

/**
 * The MCP options with their defaults, for an app at `baseURL`. The path must be one below the origin, so the
 * resource is never the issuer, in either of its forms, whose tokens the app's own API takes.
 */
export const resolveMcp = (baseURL: string, options: true | McpAuthOptions, origins: string[] = []): ResolvedMcp => {
  const { path = defaultMcpPath, additionalUrls = [], connectPage = connectRoute, connectPageSection, fetchClientMetadata } = options === true ? {} : options
  if (typeof path !== 'string' || !path.startsWith('/') || /[?#*]/.test(path) || new URL(mcpResource(baseURL, path)).pathname !== path) throw new Error(`mcp.path "${path}" must be a path below the app's origin, such as ${defaultMcpPath}`)
  if (!connectPage.startsWith('/')) throw new Error(`mcp.connectPage "${connectPage}" must be a path on the app's origin, such as ${connectRoute}`)
  if (connectPageSection !== undefined && (typeof connectPageSection !== 'string' || !connectPageSection.trim())) throw new Error('auth.mcp.connectPageSection must name a function of the app.')
  const resource = mcpResource(baseURL, path)
  return { path, connectPage, connectPageSection, resource, ...mcpAddresses(resource, additionalUrls, baseURL, origins, connectPage), ...(fetchClientMetadata && { fetchClientMetadata }) }
}

/**
 * The OAuth provider's endpoints MCP does not use, closed: managing clients (dynamic registration and client metadata
 * documents are the only ways in), OpenID Connect's userinfo and logout, and the provider's own consent endpoints,
 * whose `delete-consent` would leave the client's tokens working; the account page lists and disconnects clients.
 */
export const mcpUnusedPaths = [
  '/oauth2/create-client',
  '/oauth2/get-client',
  '/oauth2/get-clients',
  '/oauth2/update-client',
  '/oauth2/delete-client',
  '/oauth2/client/rotate-secret',
  '/oauth2/client/rotate-keys',
  '/oauth2/public-client-prelogin',
  '/oauth2/userinfo',
  '/oauth2/introspect',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
  '/oauth2/get-consent',
  '/oauth2/get-consents',
  '/oauth2/update-consent',
  '/oauth2/delete-consent',
]

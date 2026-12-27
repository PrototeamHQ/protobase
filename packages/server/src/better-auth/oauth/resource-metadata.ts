import { metadataResponse } from '@better-auth/oauth-provider'
import type { BetterAuthPlugin } from 'better-auth'
import { DPOP_SIGNING_ALGORITHMS } from 'better-auth/oauth2'
import type { ResolvedMcp } from '../mcp/mcp-plugins'
import { apiResourcePath, type OAuthApiResource } from '../oauth-api'
import { protectedResourcePath } from '../origins'

/** The provider's discovery lists every scope. A protected resource advertises only its own. */
export const resourceMetadata = (mcp: ResolvedMcp, scopes: Map<string, string>, api?: OAuthApiResource) => {
  const apiMetadata = protectedResourcePath + apiResourcePath
  const issuerHost = new URL(mcp.issuer).host
  return {
    id: 'protobase-resource-metadata',
    onRequest: async (request) => {
      const url = new URL(request.url)
      if (url.pathname !== protectedResourcePath && !url.pathname.startsWith(`${protectedResourcePath}/`)) return
      // A single endpoint has always been selected by path alone.
      const address = mcp.resources.length === 1 ? new URL(url.pathname, mcp.issuer) : url
      const resource = api && address.host === issuerHost && address.pathname === apiMetadata ? api.resource : mcp.discovery(address)
      if (!resource) return { response: new Response(null, { status: 404 }) }
      if (request.method !== 'GET' && request.method !== 'HEAD') return { response: new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } }) }
      const response = metadataResponse({
        resource,
        authorization_servers: [mcp.issuer],
        scopes_supported: [scopes.get(resource)!],
        bearer_methods_supported: ['header'],
        dpop_signing_alg_values_supported: DPOP_SIGNING_ALGORITHMS,
      })
      return { response: request.method === 'HEAD' ? new Response(null, { headers: response.headers }) : response }
    },
  } satisfies BetterAuthPlugin
}

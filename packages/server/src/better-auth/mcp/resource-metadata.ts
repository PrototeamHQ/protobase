import { metadataResponse } from '@better-auth/oauth-provider'
import type { BetterAuthPlugin } from 'better-auth'
import { DPOP_SIGNING_ALGORITHMS } from 'better-auth/oauth2'
import { protectedResourcePath } from '../origins'
import { mcpScope, type ResolvedMcp } from './mcp-plugins'

/** In front of the provider's single-resource discovery, including its root fallback. */
export const resourceMetadata = ({ discovery, issuer }: ResolvedMcp) => ({
  id: 'protobase-mcp-resource-metadata',
  onRequest: async (request) => {
    const url = new URL(request.url)
    if (url.pathname !== protectedResourcePath && !url.pathname.startsWith(`${protectedResourcePath}/`)) return
    const resource = discovery(url)
    if (!resource) return { response: new Response(null, { status: 404 }) }
    if (request.method !== 'GET' && request.method !== 'HEAD') return { response: new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } }) }
    const response = metadataResponse({
      resource,
      authorization_servers: [issuer],
      scopes_supported: [mcpScope],
      bearer_methods_supported: ['header'],
      dpop_signing_alg_values_supported: DPOP_SIGNING_ALGORITHMS,
    })
    return { response: request.method === 'HEAD' ? new Response(null, { headers: response.headers }) : response }
  },
}) satisfies BetterAuthPlugin

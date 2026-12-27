import { metadataResponse } from '@better-auth/oauth-provider'
import type { BetterAuthPlugin } from 'better-auth'
import { DPOP_SIGNING_ALGORITHMS } from 'better-auth/oauth2'
import { protectedResourcePath } from '../origins'

/** The provider's discovery lists every scope. A protected resource advertises only its own. */
export const resourceMetadata = (issuer: string, primary: string, scopes: Map<string, string>) => {
  const paths = new Map([[protectedResourcePath, primary]])
  for (const resource of scopes.keys()) paths.set(protectedResourcePath + new URL(resource).pathname, resource)
  return {
    id: 'protobase-resource-metadata',
    onRequest: async (request) => {
      const resource = paths.get(new URL(request.url).pathname)
      if (!resource) return
      if (request.method !== 'GET' && request.method !== 'HEAD') return { response: new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } }) }
      const response = metadataResponse({
        resource,
        authorization_servers: [issuer.replace(/\/$/, '')],
        scopes_supported: [scopes.get(resource)!],
        bearer_methods_supported: ['header'],
        dpop_signing_alg_values_supported: DPOP_SIGNING_ALGORITHMS,
      })
      return { response: request.method === 'HEAD' ? new Response(null, { headers: response.headers }) : response }
    },
  } satisfies BetterAuthPlugin
}

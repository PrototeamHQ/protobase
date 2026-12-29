import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { registrationGrants } from '../oauth/client-policy'

type Params = Record<string, unknown>

const isParams = (value: unknown): value is Params => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The authorization parameters with `resource` set to the one this provider protects when none is sent. The provider
 * issues a JWT access token, and so runs the grant's token-time checks (`mcpTokenClaims`, `mcpConsentCheck`), only
 * for a token with an audience; without a resource it would issue an opaque token and a refresh token with no check.
 */
export const withResource = (params: Params, resource: string): Params => (params.resource === undefined ? { ...params, resource } : params)

/** `scope` with `offline_access` added, which refresh tokens need; the resource metadata leaves it out of its scopes. */
export const withOfflineAccess = (scope: string) => {
  const scopes = scope.split(' ').filter(Boolean)
  return scopes.includes('offline_access') ? scope : [...scopes, 'offline_access'].join(' ')
}

// Dynamic registration cannot supply a back-channel logout target or a key set URL to fetch later.
const refusedRegistrationFields = ['backchannel_logout_uri', 'backchannel_logout_session_required', 'jwks_uri']
const reserved = ['clientDiscoveryId', 'client_discovery_id', 'skip_consent', 'skipConsent', 'client_credentials_scopes', 'claims', 'reference_id', 'user_id', 'resources']

/** The registration field this server refuses, when `body` has one. */
export const refusedRegistrationField = (body: unknown) => (isParams(body) ? refusedRegistrationFields.find((field) => body[field] !== undefined) : undefined)

/**
 * Before hooks that fill in what MCP clients leave out: on `authorize`, the resource (in the
 * query, or the body of a form POST, wherever the parameters are); on `register`, refusing fields that would make the
 * server call a URL the client chose (`400 invalid_client_metadata`).
 */
export const mcpRequestDefaults = (resources: string[], grants: string[], combined = false) =>
  ({
    id: 'protobase-mcp-request-defaults',
    hooks: {
      before: [
        {
          matcher: (context) => !combined && context.path === '/oauth2/authorize',
          handler: createAuthMiddleware(async (ctx) => {
            // A form POST carries the parameters in its body. A GET or a signed continuation uses the query.
            const inBody = isParams(ctx.body) && 'client_id' in ctx.body
            const params = inBody ? ctx.body : ctx.query ?? {}
            if (resources.length === 1) return { context: { [inBody ? 'body' : 'query']: withResource(params, resources[0]!) } }
            // Only the client knows which endpoint it wants. A continuation already has a signed resource.
            if (params.resource !== undefined || ctx.body?.oauth_query) return
            if (ctx.method === 'GET') throw ctx.redirect(`${ctx.context.baseURL}/error?error=invalid_target`)
            throw new APIError('BAD_REQUEST', { error: 'invalid_target' })
          }),
        },
        {
          matcher: (context) => context.path === '/oauth2/register',
          handler: createAuthMiddleware(async (ctx) => {
            const field = refusedRegistrationField(ctx.body) ?? (combined && reserved.find((key) => ctx.body?.[key] !== undefined || ctx.body?.metadata?.[key] !== undefined))
            if (field) throw new APIError('BAD_REQUEST', { error: 'invalid_client_metadata', error_description: `This server does not take ${field}.` })
            const requested = ctx.body?.grant_types
            if (requested === undefined) return
            // The provider's own grant list includes OpenID grants on a combined issuer.
            const grant_types = registrationGrants(requested, grants)
            if (!grant_types) throw new APIError('BAD_REQUEST', { error: 'invalid_client_metadata', error_description: 'grant_types must be a list of grant names including authorization_code.' })
            return { context: { body: { grant_types } } }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin

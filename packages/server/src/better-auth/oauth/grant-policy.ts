import { getCurrentAuthEndpointContext, tryGetCurrentAuthEndpointContext } from '@better-auth/core/context'
import type { ClientDiscovery, OAuthOptions, Scope } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'
import { withOfflineAccess } from '../mcp/request-defaults'
import { declaredClientsSource } from '../openid-provider/declared-clients'
import { tokenExchangeGrant } from '../openid-provider/openid-provider-options'
import { allowsGrant, documentSource, matchesResource, type ClientPolicies, type ClientPolicy } from './client-policy'
import { clientBinding, clientStore, registrationWriter } from './client-store'

const invalidGrant = () => new APIError('BAD_REQUEST', { error: 'invalid_grant', error_description: 'Grant outside the current client policy.' })
const invalidScope = () => new APIError('BAD_REQUEST', { error: 'invalid_scope', error_description: 'Scope outside the current grant.' })

export const registeredClients = (id: string): ClientDiscovery => ({ id, matches: () => true, resolve: (_ctx, _id, stored) => stored })

const resourcesOf = (value: string | string[] | undefined) => typeof value === 'string' ? [value] : value ?? []

const checkGrant = (policy: ClientPolicy, grant: string, scopes: string[], resources: string[]) => {
  if (allowsGrant(policy, grant, scopes, resources)) return
  const [resource] = resources
  if (resource && policy.resourceScopes?.has(resource) && !matchesResource(policy, resource, scopes)) throw invalidScope()
  throw invalidGrant()
}

/** Only an initial client authorization gets the offline default. A narrower consent or registration stays narrow. */
export const authorizationScope = (policy: ClientPolicy, requested: string | undefined, resources: string[], initial: boolean) => {
  const scope = requested ?? (policy.identity ? policy.scopes.join(' ') : policy.resourceScopes?.get(resources[0]!))
  if (!scope) return
  const effective = initial && !policy.identity && policy.scopes.includes('offline_access') ? withOfflineAccess(scope) : scope
  if (allowsGrant(policy, 'authorization_code', effective.split(' ').filter(Boolean), resources)) return effective
}

/**
 * The provider resolves the client before authenticating it and validating its code or refresh token. Keep that
 * resolution on the dispatch which did the lookup, including Basic and assertion authentication. No cross-request
 * cache. The code check runs before even opaque tokens are written. The refresh read precedes rotation and replay.
 */
export const grantPolicy = (policies: ClientPolicies) => {
  const resolved = new WeakMap<object, ClientPolicy>()
  const refreshResources = new WeakMap<object, string[]>()
  const discovery = (source: ClientDiscovery): ClientDiscovery => ({
    ...source,
    matches: (id) => source.matches(id) && (!policies.declared.has(id) || source.id === declaredClientsSource),
    resolve: async (ctx, id, existing) => {
      if (existing && (existing.disabled || existing.clientDiscoveryId !== source.id)) return null
      const client = await registrationWriter.run(source.id, () => source.resolve(ctx, id, existing))
      if (!client || client.clientId !== id || client.clientDiscoveryId !== source.id) return null
      const policy = policies.resolve(client)
      if (!policy) return null
      if (ctx.path === '/oauth2/authorize' && ctx.query?.response_type === 'code') {
        const scope = authorizationScope(policy, ctx.query.scope, resourcesOf(ctx.query.resource), !ctx.body?.oauth_query)
        if (!scope) throw invalidScope()
        ctx.query.scope = scope
        // The provider signs this query for the connect page. Always replace any incoming binding.
        if (source.id === documentSource) ctx.query.client_binding = clientBinding(client)
      }
      if (ctx.path === '/oauth2/token' && ctx.body.grant_type !== tokenExchangeGrant) {
        if (!policy.grantTypes.includes(ctx.body.grant_type)) throw new APIError('BAD_REQUEST', { error: 'unauthorized_client' })
        resolved.set(getCurrentAuthEndpointContext(), policy)
      }
      return { ...client, scopes: policy.scopes, grantTypes: policy.grantTypes, requirePKCE: true }
    },
  })

  const store = clientStore(policies, (row) => {
    const ctx = tryGetCurrentAuthEndpointContext()
    if (ctx?.path !== '/oauth2/token' || ctx.body?.grant_type !== 'refresh_token') return
    const policy = resolved.get(ctx)
    // The reuse and subject hooks also read this row, before the provider resolves the caller.
    if (!policy) return
    const resources = row.resources ?? []
    if (row.clientId !== policy.clientId) throw invalidGrant()
    checkGrant(policy, 'refresh_token', row.scopes, resources)
    if (ctx.body.resource !== undefined && !resources.includes(ctx.body.resource)) throw new APIError('BAD_REQUEST', { error: 'invalid_target' })
    if (ctx.body.scope !== undefined && (typeof ctx.body.scope !== 'string' || !allowsGrant(policy, 'refresh_token', ctx.body.scope.split(' '), resources))) throw invalidScope()
    refreshResources.set(ctx, resources)
  })

  const beforeIssue: NonNullable<OAuthOptions<Scope[]>['customTokenResponseFields']> = ({ grantType, verificationValue, scopes }) => {
    if (grantType === tokenExchangeGrant) return {} // The exchange checks the authenticated caller and the target itself.
    const ctx = getCurrentAuthEndpointContext()
    const policy = resolved.get(ctx)
    if (!policy) throw invalidGrant()
    if (grantType === 'authorization_code') {
      if (!verificationValue || verificationValue.query.client_id !== policy.clientId) throw invalidGrant()
      const declared = policies.declared.get(policy.clientId)
      if (declared && (!verificationValue.query.redirect_uri || !declared.redirectUris.includes(verificationValue.query.redirect_uri))) throw invalidGrant()
      const resources = verificationValue.resource ?? resourcesOf(verificationValue.query.resource)
      checkGrant(policy, grantType, scopes, resources)
      if (ctx.body?.scope !== undefined && ctx.body.scope !== scopes.join(' ')) throw invalidScope()
    } else {
      const resources = refreshResources.get(ctx)
      if (grantType !== 'refresh_token' || !resources || !allowsGrant(policy, grantType, scopes, resources)) throw invalidGrant()
    }
    return {}
  }

  return { discovery, store, beforeIssue }
}

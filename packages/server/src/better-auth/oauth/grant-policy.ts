import { defineRequestState, getCurrentAuthEndpointContext, tryGetCurrentAuthEndpointContext } from '@better-auth/core/context'
import { getOAuthProviderState, type ClientDiscovery, type OAuthOptions, type Scope } from '@better-auth/oauth-provider'
import { connectParams } from '@protobase/schema'
import { APIError } from 'better-auth/api'
import { consentReference } from '../mcp/consent-reference'
import { mcpTokenClaims, type McpTokenClaimsOptions } from '../mcp/mcp-token-claims'
import type { RoleSession } from '../roles/session-role'
import type { AuthContext } from '../organizations/store'
import { subjectProblem } from '../openid-provider/token-exchange'
import { isSessionConsent, liveConnection, liveSession, sessionConsent } from './session-consent'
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
export const grantPolicy = (policies: ClientPolicies, account?: McpTokenClaimsOptions) => {
  const { combined, connectPageSection } = policies
  const choices = Boolean(connectPageSection)
  const resolved = new WeakMap<object, ClientPolicy & { binding: string }>()
  const revision = defineRequestState(() => crypto.randomUUID())
  const authorizations = new WeakMap<object, { clientId: string; resource: string; binding: string } | null>()
  const loopback = new WeakSet<readonly string[]>()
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
      if (combined && !policy.identity && client.tokenEndpointAuthMethod === 'none' && client.applicationType !== 'web' && client.redirectUris) loopback.add(client.redirectUris)
      if (ctx.path === '/oauth2/authorize' && ctx.query?.response_type === 'code') {
        if (combined && !policy.identity && ctx.query.resource === undefined && policy.resources.length === 1 && !ctx.body?.oauth_query) ctx.query.resource = policy.resources[0]
        const scope = authorizationScope(policy, ctx.query.scope, resourcesOf(ctx.query.resource), !ctx.body?.oauth_query)
        if (!scope) throw invalidScope()
        ctx.query.scope = scope
        // The provider signs this query for the connect page. The client cannot choose a function or binding.
        delete ctx.query[connectParams.section]
        if (combined) {
          const binding = clientBinding(client, true)
          ctx.query.client_binding = binding
          ctx.query.connection_session = policy.identity ? 'false' : 'true'
          if (policy.identity) {
            if (ctx.query.prompt?.split(' ').includes('consent')) throw invalidGrant()
            authorizations.set(getCurrentAuthEndpointContext(), null)
          } else {
            if (ctx.query.claims !== undefined || ctx.query.id_token_hint !== undefined) throw invalidScope()
            if (connectPageSection) ctx.query[connectParams.section] = connectPageSection
            authorizations.set(getCurrentAuthEndpointContext(), { clientId: id, resource: ctx.query.resource, binding })
          }
        } else {
          delete ctx.query.connection_session
          if (source.id === documentSource) ctx.query.client_binding = clientBinding(client)
        }
      }
      if (ctx.path === '/oauth2/token' && ctx.body.grant_type !== tokenExchangeGrant) {
        if (!policy.grantTypes.includes(ctx.body.grant_type)) throw new APIError('BAD_REQUEST', { error: 'unauthorized_client' })
        if (policy.identity && ctx.body.resource !== undefined) throw invalidGrant()
        resolved.set(getCurrentAuthEndpointContext(), { ...policy, binding: clientBinding(client, combined) })
      }
      return { ...client, scopes: policy.scopes, grantTypes: policy.grantTypes, requirePKCE: true }
    },
  })

  const validateRedirectUri: NonNullable<OAuthOptions<Scope[]>['validateRedirectUri']> = (uri, registered, matched) =>
    registered.includes(uri) || (loopback.has(registered) && matched && !policies.reserved.has(uri))

  // During consent the provider has verified the signed request. During authorization use the resolved
  // request, including any defaults applied after the provider first saved its query.
  const reference = async (context: AuthContext, user: { id: string }, session: RoleSession & { id: string }, scopes: string[]) => {
    if (!combined) return consentReference(context, { user, session })
    const ctx = getCurrentAuthEndpointContext()
    let request = authorizations.get(ctx)
    if (ctx.path === '/oauth2/consent') {
      const signed = new URLSearchParams((await getOAuthProviderState())?.query)
      request = { clientId: signed.get('client_id')!, resource: signed.get('resource')!, binding: signed.get('client_binding')! }
    }
    if (request === null) return
    if (!request?.clientId || !request.resource || !request.binding) throw invalidGrant()
    const grant = await consentReference(context, { user, session })
    return sessionConsent({ ...request, userId: user.id, scopes, choices }, grant, await revision.get())
  }

  const store = clientStore(policies, async (row) => {
    const ctx = tryGetCurrentAuthEndpointContext()
    if (ctx?.path !== '/oauth2/token' || ctx.body?.grant_type !== 'refresh_token') return
    const policy = resolved.get(ctx)
    // The reuse and subject hooks also read this row, before the provider resolves the caller.
    if (!policy) return
    const resources = row.resources ?? []
    if (row.clientId !== policy.clientId || (!combined && isSessionConsent(row.referenceId))) throw invalidGrant()
    checkGrant(policy, 'refresh_token', row.scopes, resources)
    if (ctx.body.resource !== undefined && !resources.includes(ctx.body.resource)) throw new APIError('BAD_REQUEST', { error: 'invalid_target' })
    if (ctx.body.scope !== undefined && (typeof ctx.body.scope !== 'string' || !allowsGrant(policy, 'refresh_token', ctx.body.scope.split(' '), resources))) throw invalidScope()
    if (combined) {
      if (!row.sessionId || !row.userId) throw invalidGrant()
      if (policy.identity) {
        // The MCP wrapper's retry allowance is only for MCP. Preserve normal OpenID reuse handling.
        row.rotationReplayExpiresAt = null
        if (row.referenceId || !await liveSession(ctx.context.adapter, row.userId, row.sessionId)) throw invalidGrant()
      } else if (row.revoked) {
        // A matching retry returns a cached response without calling any of the issuance hooks.
        const connection = { clientId: row.clientId, userId: row.userId, sessionId: row.sessionId, binding: policy.binding, resource: resources[0]!, scopes: row.scopes, choices }
        if (!row.referenceId || !account || !await liveConnection(ctx.context, connection, 'referenceId', row.referenceId)) throw invalidGrant()
        const user = await ctx.context.internalAdapter.findUserById(row.userId)
        await mcpTokenClaims(ctx.context, account, user, row.referenceId)
      }
    }
    refreshResources.set(ctx, resources)
  })

  const beforeIssue: NonNullable<OAuthOptions<Scope[]>['customTokenResponseFields']> = async ({ grantType, verificationValue, scopes, user }) => {
    if (grantType === tokenExchangeGrant) return {} // The exchange checks the authenticated caller and the target itself.
    const ctx = getCurrentAuthEndpointContext()
    const policy = resolved.get(ctx)
    if (!policy) throw invalidGrant()
    if (combined && policy.identity && subjectProblem(user ?? null)) throw invalidGrant()
    if (grantType === 'authorization_code') {
      if (!verificationValue || verificationValue.query.client_id !== policy.clientId) throw invalidGrant()
      if (combined && (!user || user.id !== verificationValue.userId || !('client_binding' in verificationValue.query) || verificationValue.query.client_binding !== policy.binding)) throw invalidGrant()
      if (combined && policy.identity && (!verificationValue.sessionId || !await liveSession(ctx.context.adapter, verificationValue.userId, verificationValue.sessionId))) throw invalidGrant()
      const declared = policies.declared.get(policy.clientId)
      if (declared && (!verificationValue.query.redirect_uri || !declared.redirectUris.includes(verificationValue.query.redirect_uri))) throw invalidGrant()
      const resources = verificationValue.resource ?? resourcesOf(verificationValue.query.resource)
      if (ctx.body?.resource !== undefined && !resources.includes(ctx.body.resource)) throw invalidGrant()
      checkGrant(policy, grantType, scopes, resources)
      if (ctx.body?.scope !== undefined && ctx.body.scope !== scopes.join(' ')) throw invalidScope()
    } else {
      const resources = refreshResources.get(ctx)
      if (grantType !== 'refresh_token' || !resources || !allowsGrant(policy, grantType, scopes, resources)) throw invalidGrant()
    }
    return {}
  }

  return { discovery, store, beforeIssue, reference, validateRedirectUri }
}

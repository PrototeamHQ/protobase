import { hostClientPrefix } from '../host-client'
import { mcpScope, type ResolvedMcp } from '../mcp/mcp-plugins'
import type { OAuthApiResource } from '../oauth-api'
import { onAudienceHost } from '../openid-provider/audience-patterns'
import { declaredClientsSource } from '../openid-provider/declared-clients'
import { openIdScopes, tokenExchangeGrant, type ResolvedOpenIdProvider } from '../openid-provider/openid-provider-options'

/** The provider persists the id of the discovery that owns a row, separately from client metadata. */
export const operatorSource = 'operator'
export const dynamicSource = 'dynamic'
export const documentSource = 'cimd'

export type Client = {
  clientId: string
  clientDiscoveryId?: string | null
  disabled?: boolean | null
  scopes?: string[] | null
  grantTypes?: string[] | null
  redirectUris?: string[] | null
  tokenEndpointAuthMethod?: string | null
  skipConsent?: boolean | null
  requirePKCE?: boolean | null
  clientCredentialsScopes?: string[] | null
  applicationType?: string | null
  jwksUri?: string | null
  responseTypes?: string[] | null
}

type Permissions = { scopes: string[]; grantTypes: string[]; resources: string[]; resourceScopes?: Map<string, string> }
export type ClientPolicy = Permissions & { clientId: string; identity: boolean }
export type ProviderConfig = { openId?: ResolvedOpenIdProvider; mcp?: Pick<ResolvedMcp, 'resources' | 'connectPageSection'>; api?: OAuthApiResource }

export const identityPermissions = (exchange = false): Permissions => ({
  scopes: exchange ? [...openIdScopes, 'offline_access'] : openIdScopes,
  grantTypes: exchange ? ['authorization_code', 'refresh_token', tokenExchangeGrant] : ['authorization_code'],
  resources: [],
})

export const selfRegistration = (mcp: Pick<ResolvedMcp, 'resources'>, api?: OAuthApiResource) => {
  const resourceScopes = new Map<string, string>()
  if (api) resourceScopes.set(api.resource, 'api')
  for (const resource of mcp.resources) resourceScopes.set(resource, mcpScope)
  return {
    scopes: [...new Set(resourceScopes.values()), 'offline_access'],
    grantTypes: ['authorization_code', 'refresh_token'],
    resources: [...resourceScopes.keys()],
    resourceScopes,
  }
}

/** Each grant covers one resource and its own scope. Only offline access can accompany it. */
export const matchesResource = (policy: Permissions, resource: string, scopes: string[]) => {
  const required = policy.resourceScopes?.get(resource)
  return !!required && scopes.includes(required) && scopes.every((scope) => scope === required || scope === 'offline_access')
}

const registrationScopes = ['api', mcpScope, 'offline_access']

const subset = (values: string[], allowed: string[]) => Array.isArray(values) && values.every((value) => allowed.includes(value))

// A client can advertise grants for several servers. Keep the ones offered here, including the required code grant.
export const registrationGrants = (requested: unknown, allowed: string[]): string[] | undefined => {
  if (!Array.isArray(requested) || !requested.every((grant) => typeof grant === 'string' && grant.trim())) return
  const grants = requested.filter((grant) => allowed.includes(grant))
  if (grants.includes('authorization_code')) return grants
}

/** Resolve privileges only from a server-owned source. A missing scope list must never reach the provider's fallback. */
export const clientPolicies = ({ openId, mcp, api }: ProviderConfig) => {
  const combined = Boolean(openId && mcp)
  const declared = new Map(openId?.clients.map((client) => [client.clientId, client]))
  const audiences = openId?.audiences ?? []
  const external = mcp && selfRegistration(mcp, api)
  const reserved = new Set(openId?.clients.flatMap((client) => client.redirectUris))
  const resolve = (client: Client): ClientPolicy | undefined => {
    const { clientId, clientDiscoveryId: source, redirectUris } = client
    if (!clientId || clientId.startsWith(hostClientPrefix) || client.disabled || !redirectUris?.length || client.clientCredentialsScopes?.length || client.requirePKCE === false) return
    if (onAudienceHost(audiences, clientId) || redirectUris.some((uri) => onAudienceHost(audiences, uri))) return
    const config = declared.get(clientId)
    if (source === declaredClientsSource) {
      if (!config || !subset(redirectUris, config.redirectUris)) return
      return { clientId, identity: true, ...identityPermissions(config.exchange) }
    }
    if (config || redirectUris.some((uri) => reserved.has(uri))) return
    const identity = source === operatorSource && !!openId
    const self = source === dynamicSource || source === documentSource
    const ceiling = identity ? identityPermissions(client.grantTypes?.includes(tokenExchangeGrant)) : self && external
    if (!ceiling || (!identity && client.skipConsent)) return
    if (combined && self) {
      if (client.responseTypes?.some((type) => type !== 'code')) return
      if (client.jwksUri) {
        // Only document discovery supplies the protected transport for a self-registered key set.
        if (source !== documentSource || client.tokenEndpointAuthMethod !== 'private_key_jwt') return
        const keys = URL.parse(client.jwksUri)
        if (keys?.protocol !== 'https:' || keys.origin !== URL.parse(clientId)?.origin) return
      }
    }
    const registered = client.scopes?.length ? client.scopes : [identity ? 'openid' : mcpScope]
    const requested = client.grantTypes?.length ? client.grantTypes : ['authorization_code']
    if (!subset(registered, identity ? ceiling.scopes : registrationScopes)) return
    const grants = registrationGrants(requested, ceiling.grantTypes)
    if (!grants || (identity && grants.length !== requested.length)) return
    // A registration can outlive a resource. Narrow it to the scopes still offered, never the grant itself.
    const scopes = registered.filter((scope) => ceiling.scopes.includes(scope))
    if (!identity && !scopes.some((scope) => scope === mcpScope || scope === 'api')) return
    // The provider supports refresh with the code grant when offline access was allowed at consent.
    const grantTypes = !identity && scopes.includes('offline_access') ? ceiling.grantTypes : grants
    return { ...ceiling, clientId, identity, scopes, grantTypes }
  }
  return { resolve, declared, audiences, external, combined, reserved, connectPageSection: mcp?.connectPageSection }
}

export type ClientPolicies = ReturnType<typeof clientPolicies>

/** Both the stored grant and what the client asks to receive must fit the current policy. */
export const allowsGrant = (policy: ClientPolicy, grant: string, scopes: string[], resources: string[] = []) => {
  if (!policy.grantTypes.includes(grant) || !scopes?.length || !subset(scopes, policy.scopes)) return false
  if (grant === tokenExchangeGrant && (!policy.identity || !scopes.includes('openid'))) return false
  if (grant === 'refresh_token' && !policy.scopes.includes('offline_access')) return false
  if (policy.identity) return resources.length === 0
  return resources.length === 1 && matchesResource(policy, resources[0]!, scopes)
}

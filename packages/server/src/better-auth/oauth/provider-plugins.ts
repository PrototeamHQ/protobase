import { createCimdClientDiscovery } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { mcp as mcpProvider } from '@better-auth/mcp'
import { oauthProvider, type OAuthOptions, type Scope } from '@better-auth/oauth-provider'
import { mcpConnectedApps } from '../mcp/connected-apps'
import { mcpConsentCheck } from '../mcp/consent-check'
import { mcpAccessTokenSeconds, type ResolvedMcp } from '../mcp/mcp-plugins'
import { mcpTokenClaims } from '../mcp/mcp-token-claims'
import { mcpRefreshReuse } from '../mcp/refresh-reuse'
import { mcpRequestDefaults } from '../mcp/request-defaults'
import { mcpGrantRevocation } from '../mcp/revoke-grants'
import { mcpSetupGate } from '../mcp/setup-gate'
import { mcpSignedQueryGuard } from '../mcp/signed-query-guard'
import type { BetterAuthNames } from '../names/better-auth-names'
import { backchannelLogoutPlugin } from '../openid-provider/backchannel-logout'
import { declaredClients } from '../openid-provider/declared-client-discovery'
import { subjectsPlugin } from '../openid-provider/grant-subjects'
import { idTokenClaims } from '../openid-provider/id-token-claims'
import { accessTokenSeconds, idTokenSeconds, type ResolvedOpenIdProvider } from '../openid-provider/openid-provider-options'
import { operatorClientsOnly, operatorClientsPlugin } from '../openid-provider/operator-clients'
import { tokenExchange } from '../openid-provider/token-exchange'
import type { RoleDefinitions } from '../organizations/role-definitions'
import type { AuthContext } from '../organizations/store'
import type { SignInPolicy } from '../sign-in-policy'
import { clientPolicies, dynamicSource, identityPermissions, operatorSource, type ProviderConfig } from './client-policy'
import { connectionSessions } from './connection-session'
import { grantPolicy, registeredClients } from './grant-policy'
import { requestPolicy } from './request-policy'
import { resourceMetadata } from './resource-metadata'

type Options = Pick<ProviderConfig, 'api'> & {
  mcp?: ResolvedMcp
  openId?: ResolvedOpenIdProvider
  organizations: boolean
  mail: boolean
  defaultPolicy: SignInPolicy
  definitions: RoleDefinitions
  context: () => Promise<AuthContext>
  names: BetterAuthNames
}

/** One provider after the JWT and staff plugins. Discovery advertises the union, each client gets its own policy. */
export const providerPlugins = (options: Options) => {
  const { openId, mcp, organizations, mail, defaultPolicy, definitions, context, names } = options
  const policies = clientPolicies(options)
  const account = { organizations, mail, defaultPolicy }
  const { discovery, store, beforeIssue, reference, validateRedirectUri } = grantPolicy(policies, account)
  const connectPage = (mcp ?? openId!).connectPage
  const { external, combined } = policies
  const identity = openId && identityPermissions(true)
  const scopes = [...new Set([...(identity?.scopes ?? []), ...(external?.scopes ?? [])])]
  const grantTypes = identity?.grantTypes ?? external!.grantTypes
  const provider: OAuthOptions<Scope[]> = {
    loginPage: connectPage,
    consentPage: connectPage,
    scopes,
    grantTypes,
    accessTokenExpiresIn: mcp ? mcpAccessTokenSeconds : accessTokenSeconds,
    allowDynamicClientRegistration: !!mcp,
    allowUnauthenticatedClientRegistration: !!mcp,
    clientRegistrationDefaultScopes: external?.scopes ?? [],
    clientRegistrationAllowedScopes: external?.scopes ?? [],
    clientRegistrationDefaultResources: external?.resources ?? [],
    resources: external?.resources ?? [],
    enforcePerClientResources: true,
    postLogin: {
      page: connectPage,
      // The connect page resumes through /oauth2/continue itself.
      shouldRedirect: () => false,
      consentReferenceId: async ({ user, session, scopes }) => mcp ? reference(await context(), user, session, scopes) : undefined,
    },
    customTokenResponseFields: beforeIssue,
    schema: names.moduleSchema('mcp'),
    ...(mcp && {
      clientRegistrationDefaultApplicationType: 'infer',
      ...(!combined && {
        customAccessTokenClaims: async ({ user, referenceId }) => ({
          ...await mcpTokenClaims(await context(), account, user, referenceId),
          standing: 'grant',
        }),
      }),
    }),
    ...(openId && { validateRedirectUri, idTokenExpiresIn: idTokenSeconds, customIdTokenClaims: idTokenClaims }),
    extensions: [
      ...(mcp ? [
        mcpConsentCheck(combined ? account : undefined),
        { clientDiscovery: [
          discovery(registeredClients(dynamicSource)),
          discovery(createCimdClientDiscovery({ fetchClientMetadataResource: mcp.fetchClientMetadata ?? fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' })),
        ] },
      ] : []),
      ...(openId ? [
        { clientDiscovery: [discovery(declaredClients(openId.clients)), discovery(registeredClients(operatorSource))] },
        tokenExchange(policies, openId.subject),
      ] : []),
    ],
  }

  return [
    store,
    ...(combined ? [connectionSessions()] : []),
    mcpSignedQueryGuard(),
    ...(mcp && external ? [mcpRequestDefaults(mcp.resources, external.grantTypes, combined)] : []),
    mcpSetupGate({ mail, defaultPolicy, connectPage }),
    ...(openId && !mcp ? [operatorClientsOnly(openId.audiences, openId.clients)] : []),
    ...(mcp && external && (combined || options.api || mcp.resources.length > 1) ? [resourceMetadata(mcp, external.resourceScopes, options.api)] : []),
    // The MCP wrapper adds protected resource discovery and its 30-second refresh retry window.
    mcp ? mcpProvider({ ...provider, resource: mcp.resource }) : oauthProvider(provider),
    requestPolicy(policies),
    ...(mcp ? [mcpGrantRevocation(combined), mcpRefreshReuse(combined), mcpConnectedApps({ definitions, combined })] : []),
    ...(openId ? [operatorClientsPlugin(openId.audiences), backchannelLogoutPlugin(), ...(openId.subject === 'user' ? [] : [subjectsPlugin(openId.subject)])] : []),
  ]
}

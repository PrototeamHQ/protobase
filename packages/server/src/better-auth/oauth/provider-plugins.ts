import { createCimdClientDiscovery } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { mcp as mcpProvider } from '@better-auth/mcp'
import { oauthProvider, type OAuthOptions, type Scope } from '@better-auth/oauth-provider'
import { mcpConnectedApps } from '../mcp/connected-apps'
import { mcpConsentCheck } from '../mcp/consent-check'
import { consentReference } from '../mcp/consent-reference'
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
import type { RoleSession } from '../roles/session-role'
import type { SignInPolicy } from '../sign-in-policy'
import { clientPolicies, dynamicSource, identityPermissions, operatorSource, type ProviderConfig } from './client-policy'
import { grantPolicy, registeredClients } from './grant-policy'
import { requestPolicy } from './request-policy'
import { resourceMetadata } from './resource-metadata'

type Options = Pick<ProviderConfig, 'api'> & ({ mcp: ResolvedMcp; openId?: never } | { openId: ResolvedOpenIdProvider; mcp?: never }) & {
  organizations: boolean
  mail: boolean
  defaultPolicy: SignInPolicy
  definitions: RoleDefinitions
  context: () => Promise<AuthContext>
  names: BetterAuthNames
}

/** One provider after the JWT and staff plugins. Only the active mode contributes routes, claims and grants. */
export const providerPlugins = (options: Options) => {
  const { openId, mcp, organizations, mail, defaultPolicy, definitions, context, names } = options
  const policies = clientPolicies(options)
  const { discovery, store, beforeIssue } = grantPolicy(policies)
  const connectPage = (mcp ?? openId).connectPage
  const { external } = policies
  const { scopes, grantTypes } = external ?? identityPermissions(true)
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
      consentReferenceId: async ({ user, session }) => mcp ? consentReference(await context(), { user, session: session as RoleSession }) : undefined,
    },
    customTokenResponseFields: beforeIssue,
    schema: names.moduleSchema('mcp'),
    ...(mcp && {
      clientRegistrationDefaultApplicationType: 'infer',
      customAccessTokenClaims: async ({ user, referenceId }) => ({
        ...await mcpTokenClaims(await context(), { organizations, mail, defaultPolicy }, user, referenceId),
        standing: 'grant',
      }),
      extensions: [
        mcpConsentCheck(),
        { clientDiscovery: [
          discovery(registeredClients(dynamicSource)),
          discovery(createCimdClientDiscovery({ fetchClientMetadataResource: mcp.fetchClientMetadata ?? fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' })),
        ] },
      ],
    }),
    ...(openId && {
      validateRedirectUri: (uri, registered) => registered.includes(uri),
      idTokenExpiresIn: idTokenSeconds,
      customIdTokenClaims: idTokenClaims,
      extensions: [
        { clientDiscovery: [discovery(declaredClients(openId.clients)), discovery(registeredClients(operatorSource))] },
        tokenExchange(policies, openId.subject),
      ],
    }),
  }

  return [
    store,
    mcpSignedQueryGuard(),
    ...(mcp ? [mcpRequestDefaults(mcp.resources, grantTypes)] : []),
    mcpSetupGate({ mail, defaultPolicy, connectPage }),
    ...(openId ? [operatorClientsOnly(openId.audiences, openId.clients)] : []),
    ...(mcp && external && (options.api || mcp.resources.length > 1) ? [resourceMetadata(mcp, external.resourceScopes, options.api)] : []),
    // The MCP wrapper adds protected resource discovery and its 30-second refresh retry window.
    mcp ? mcpProvider({ ...provider, resource: mcp.resource }) : oauthProvider(provider),
    requestPolicy(policies),
    ...(mcp ? [mcpGrantRevocation(), mcpRefreshReuse(), mcpConnectedApps({ definitions })] : []),
    ...(openId ? [operatorClientsPlugin(openId.audiences), backchannelLogoutPlugin(), ...(openId.subject === 'user' ? [] : [subjectsPlugin(openId.subject)])] : []),
  ]
}

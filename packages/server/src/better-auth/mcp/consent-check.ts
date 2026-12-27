import type { OAuthProviderExtension } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'
import { extendConnection, redeemConnection } from '../oauth/connection-session'
import { clientBinding } from '../oauth/client-store'
import { isSessionConsent, liveConnection } from '../oauth/session-consent'
import { mcpTokenClaims, type McpTokenClaimsOptions } from './mcp-token-claims'

/** Better Auth's model of the consents the OAuth provider stores, one per client, user and grant. */
export const consentModel = 'oauthConsent'

const disconnected = () => new APIError('BAD_REQUEST', { error: 'invalid_grant', error_description: 'You disconnected this client: connect it again.' })

/**
 * A provider extension that makes the consent the one source of truth for issuing tokens: every MCP access token, at
 * the code exchange and at each refresh, needs the consent of its client, user and grant (`referenceId`) to still
 * exist. Disconnecting a client deletes its consents, so a code issued just before, or a refresh token left over,
 * gets `invalid_grant`. It runs before the provider writes a new refresh token.
 */
export const mcpConsentCheck = (account?: McpTokenClaimsOptions & { choices: boolean }): OAuthProviderExtension => ({
  claims: {
    accessToken: async ({ ctx, client, user, referenceId, resources, scopes, sessionId, grantType }) => {
      // The provider also collects claims when validating an opaque OpenID exchange subject.
      if (account && grantType === undefined) return {}
      if (!user || !referenceId) throw disconnected()
      if (account) {
        if (!sessionId || resources?.length !== 1) throw disconnected()
        const connection = { clientId: client.clientId, userId: user.id, sessionId, resource: resources[0]!, scopes, binding: clientBinding(client, true), choices: account.choices }
        const id = await liveConnection(ctx.context, connection, 'referenceId', referenceId)
        if (!id) throw disconnected()
        const { email, ...access } = await mcpTokenClaims(ctx.context, account, user, referenceId)
        if (grantType === 'authorization_code') await redeemConnection(ctx.context, { ...connection, referenceId })
        else await extendConnection(ctx.context, sessionId, user.id)
        return { ...access, standing: 'grant', consent_id: id }
      }
      if (isSessionConsent(referenceId)) throw disconnected()
      const where = [
        { field: 'clientId', value: client.clientId },
        { field: 'userId', value: user.id },
        { field: 'referenceId', value: referenceId },
      ]
      const consent = await ctx.context.adapter.findOne<{ scopes: string[]; resources?: string[] }>({ model: consentModel, where })
      if (!consent || !scopes.every((scope) => consent.scopes.includes(scope)) || resources?.some((uri) => !consent.resources?.includes(uri))) throw disconnected()
      return {}
    },
  },
})

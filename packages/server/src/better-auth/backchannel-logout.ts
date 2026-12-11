import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint } from 'better-auth/api'
import { decodeJwt } from 'jose'
import * as z from 'zod'
import { endSid, spendLogoutToken } from './ended-sids'
import { backchannelLogoutPath, verifyLogoutToken } from './logout-token'
import type { IdTokenVerification } from './sign-in-token'

type Provider = { id: string; idToken?: IdTokenVerification | { verify: unknown } }

// The issuer a token names, before it is verified, which only picks the provider to verify it against.
const claimedIssuer = (token: string) => {
  try {
    const { iss } = decodeJwt(token)
    return typeof iss === 'string' ? iss : undefined
  } catch {
    return
  }
}

const invalid = () => new APIError('BAD_REQUEST', { error: 'invalid_request', error_description: 'The logout token is not valid for this app.' })

// The specification's form post is the only body the endpoint takes.
const endpointOptions = { method: 'POST' as const, body: z.object({ logout_token: z.string() }), metadata: { allowedMediaTypes: ['application/x-www-form-urlencoded'] } }

/**
 * OpenID Connect Back-Channel Logout for the providers whose ID tokens sign in (`tokenSignIn`): the provider posts a
 * logout token to `POST /api/auth/backchannel-logout` as the form field `logout_token` when one of its sessions ends,
 * and every session here that began with a token sign-in in that session (its `sid`) ends, at once (`endSid`). The
 * token must come from one of those providers, verified against its own issuer, keys and client id
 * (`verifyLogoutToken`), and is taken once, by its `jti` (`spendLogoutToken`); otherwise the answer is `400`, and
 * nothing ends.
 */
export const backchannelLogoutPlugin = (tokenSignIn: { provider: string; clientId: string }[]) =>
  ({
    id: 'protobase-backchannel-logout',
    endpoints: {
      backchannelLogout: createAuthEndpoint(backchannelLogoutPath, endpointOptions, async (ctx) => {
        ctx.setHeader('Cache-Control', 'no-store')
        const token = ctx.body.logout_token
        const issuer = claimedIssuer(token)
        const providers = ctx.context.socialProviders as Provider[]
        // Each provider with that issuer, as two may share one with different client ids, until one takes the token.
        for (const signIn of tokenSignIn) {
          const verification = providers.find(({ id }) => id === signIn.provider)?.idToken
          if (!verification || 'verify' in verification || verification.issuer !== issuer) continue
          const claims = await verifyLogoutToken(token, verification, signIn.clientId)
          if (!claims) continue
          if (!(await spendLogoutToken(ctx.context, { issuer: claims.iss, jti: claims.jti, exp: claims.exp }))) throw invalid()
          await endSid(ctx.context, signIn.provider, claims.sid)
          return ctx.json({})
        }
        throw invalid()
      }),
    },
  }) satisfies BetterAuthPlugin

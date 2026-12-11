import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint } from 'better-auth/api'
import { decodeJwt } from 'jose'
import * as z from 'zod'
import { endSids } from './ended-sids'
import { backchannelLogoutPath, verifyLogoutToken, type LogoutClaims } from './logout-token'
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
 * and every session here that began with a token sign-in in that session (its `sid`) ends, at once (`endSids`). The
 * token must come from one of those providers, verified against its own issuer, keys and client id
 * (`verifyLogoutToken`), and is taken once, by its `jti`; otherwise the answer is `400`, and nothing ends.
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
        // Every provider with that issuer whose keys and client id take the token, as two may share an issuer and a client id.
        const taken: { provider: string; claims: LogoutClaims }[] = []
        for (const signIn of tokenSignIn) {
          const verification = providers.find(({ id }) => id === signIn.provider)?.idToken
          if (!verification || 'verify' in verification || verification.issuer !== issuer) continue
          const claims = await verifyLogoutToken(token, verification, signIn.clientId)
          if (claims) taken.push({ provider: signIn.provider, claims })
        }
        const [first] = taken
        if (!first) throw invalid()
        const ended = taken.map(({ provider, claims }) => ({ provider, sid: claims.sid }))
        if (!(await endSids(ctx.context, { issuer: first.claims.iss, jti: first.claims.jti, exp: first.claims.exp }, ended))) throw invalid()
        return ctx.json({})
      }),
    },
  }) satisfies BetterAuthPlugin

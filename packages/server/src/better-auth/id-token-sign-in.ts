import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { decodeJwt } from 'jose'
import type { BetterAuthNames } from './names/better-auth-names'
import { isEndedSid, savePendingSignIn, saveSessionSignIn } from './ended-sids'
import { deviceSignedOut, isRefusedAccount } from './platform-devices'
import { secondStepPaths, setTwoFactorIdentifier, twoFactorCookie } from './second-step-notes'
import { pendingSignIn, sessionSignIn, sidOf, type SessionSignIn } from './session-sign-in'
import type { SignInRefusal } from './sign-in-enforcement'
import { invalidSignInToken, verifySignInToken, type IdTokenVerification } from './sign-in-token'
import { saveTokenSession, useSignInToken } from './sign-in-token-uses'

// Better Auth signs in, or links, with an ID token a client posts instead of sending the browser through the provider.
const idTokenPaths = ['/sign-in/social', '/link-social']

export const tokenSignInOff: SignInRefusal = { code: 'TOKEN_SIGN_IN_OFF', message: 'Signing in with an ID token is turned off for this app.' }

export const signInTokenUsed: SignInRefusal = { code: 'TOKEN_USED', message: 'This sign-in token has been used already.' }

export const providerSessionEnded: SignInRefusal = { code: 'PROVIDER_SESSION_ENDED', message: 'The provider signed this session out; sign in there again.' }

/** Whether a request to `path` with `body` posts an ID token to sign in or link with. */
export const postsIdToken = (path: string | undefined, body: unknown) =>
  path !== undefined && idTokenPaths.includes(path) && typeof body === 'object' && body !== null && (body as { idToken?: unknown }).idToken !== undefined

/** The one of `providers` a request that posts an ID token signs in with, if any: a token sign-in is never a link. */
export const tokenSignInWith = <Provider extends { provider: string }>(path: string, body: unknown, providers: Provider[]) =>
  path === '/sign-in/social' ? providers.find(({ provider }) => (body as { provider?: unknown }).provider === provider) : undefined

export type IdTokenSignInOptions = {
  /**
   * The platform sign-in providers whose ID tokens sign in (`PlatformSignIn.tokenSignIn`): each one's id and client id,
   * and whether its accounts are devices (`PlatformSignIn.devices`).
   */
  tokenSignIn?: { provider: string; clientId: string; devices?: boolean }[]
}

type Provider = { id: string; idToken?: IdTokenVerification | { verify: unknown } }

// The claims of the token a token sign-in posted, which the hook before Better Auth signed in with it verified.
const postedClaims = (body: unknown) => decodeJwt((body as { idToken: { token: string } }).idToken.token)

// The token sign-in a second step finishes, read before the step spends its challenge, which the note outlives, so the
// session it starts records the sign-in however late it starts: by the request's auth context, which its hooks share.
const stepSignIns = new WeakMap<object, { identifier: string; signIn: SessionSignIn }>()

/**
 * Refuses signing in or linking with a posted ID token (`403 TOKEN_SIGN_IN_OFF`), for every provider but those
 * `tokenSignIn` names, and only for signing in: Better Auth accepts one from any provider that verifies ID tokens,
 * without a nonce or a limit on replay. A token posted for one of those providers must be a sign-in token for this
 * app from that provider alone, verified against its own issuer, keys and client id (`verifySignInToken`), else `401
 * INVALID_TOKEN`, and signs in once, else `401 TOKEN_USED`; a device the person signed out never signs in again, `403
 * DEVICE_SIGNED_OUT`; a token of a session the provider signed out moments ago (`isEndedSid`), `401
 * PROVIDER_SESSION_ENDED`, also when it ends before the second step is offered or while the sign-in waits for it. Then Better Auth signs in the person it links to, never signing anyone up. The session it starts is noted as a token session, which never
 * counts as recently signed in (`isRecentlyConfirmed`), and records the provider, the token's `sid` and its
 * `device_name` (`sessionSignIn`), also when it starts only once the second step is taken.
 */
export const idTokenSignInPlugin = ({ tokenSignIn = [] }: IdTokenSignInOptions, names: BetterAuthNames) =>
  ({
    id: 'protobase-id-token-sign-in',
    schema: { session: { fields: names.fields('session', ['signInProvider', 'signInSid', 'deviceName']) } },
    hooks: {
      before: [
        {
          matcher: (context) => context.path !== undefined && idTokenPaths.includes(context.path),
          handler: createAuthMiddleware(async (ctx) => {
            if (!postsIdToken(ctx.path, ctx.body)) return
            const signIn = tokenSignInWith(ctx.path, ctx.body, tokenSignIn)
            if (!signIn) throw new APIError('FORBIDDEN', tokenSignInOff)
            const token = (ctx.body as { idToken?: { token?: unknown } }).idToken?.token
            const provider = (ctx.context.socialProviders as Provider[]).find(({ id }) => id === signIn.provider)
            // A provider whose discovery failed at startup is not there; Better Auth answers that it is not found.
            if (!provider) return
            const verification = provider.idToken && !('verify' in provider.idToken) ? provider.idToken : undefined
            const claims = typeof token === 'string' && verification ? await verifySignInToken(token, verification, signIn.clientId) : undefined
            if (!claims) throw new APIError('UNAUTHORIZED', invalidSignInToken)
            if (signIn.devices && (await isRefusedAccount(ctx.context, signIn.provider, claims.sub!))) throw new APIError('FORBIDDEN', deviceSignedOut)
            const sid = sidOf(claims)
            if (sid && (await isEndedSid(ctx.context, signIn.provider, sid))) throw new APIError('UNAUTHORIZED', providerSessionEnded)
            if (!(await useSignInToken(ctx.context, { ...claims, iss: claims.iss!, exp: claims.exp! }))) throw new APIError('UNAUTHORIZED', signInTokenUsed)
          }),
        },
        {
          matcher: (context) => context.path !== undefined && secondStepPaths.includes(context.path),
          handler: createAuthMiddleware(async (ctx) => {
            if (tokenSignIn.length === 0) return
            const identifier = await ctx.getSignedCookie(ctx.context.createAuthCookie(twoFactorCookie).name, ctx.context.secret)
            if (!identifier) return
            const signIn = await pendingSignIn.read(ctx.context, identifier)
            if (signIn) stepSignIns.set(ctx.context, { identifier, signIn })
          }),
        },
      ],
      after: [
        {
          matcher: (context) => context.path === '/sign-in/social' || (context.path !== undefined && secondStepPaths.includes(context.path)),
          handler: createAuthMiddleware(async (ctx) => {
            if (tokenSignIn.length === 0) return
            const cookieName = ctx.context.createAuthCookie(twoFactorCookie).name
            const session = ctx.context.newSession?.session
            if (ctx.path !== '/sign-in/social') {
              const step = stepSignIns.get(ctx.context)
              if (!session || !step) return
              await pendingSignIn.forget(ctx.context, step.identifier)
              // The provider may have signed its session out while the second step waited: its new session ends at once.
              if (!(await saveSessionSignIn(ctx.context, session.token, step.signIn))) throw new APIError('UNAUTHORIZED', providerSessionEnded)
              return
            }
            const provider = postsIdToken(ctx.path, ctx.body) ? tokenSignInWith(ctx.path, ctx.body, tokenSignIn) : undefined
            if (!provider) return
            const signIn = sessionSignIn(provider.provider, postedClaims(ctx.body))
            // No new session when it was refused, or while the second step is due (the two-factor plugin ended it).
            if (session) {
              await saveTokenSession(ctx.context, session)
              // A logout of its provider session since the check before may have committed: the session ends at once.
              if (!(await saveSessionSignIn(ctx.context, session.token, signIn))) throw new APIError('UNAUTHORIZED', providerSessionEnded)
              return
            }
            const identifier = setTwoFactorIdentifier(ctx.context.responseHeaders, cookieName)
            if (!identifier) return
            // A logout of its provider session since the check before may have committed: the second step is not offered.
            if (!(await savePendingSignIn(ctx.context, pendingSignIn.identifier(identifier), identifier, signIn))) throw new APIError('UNAUTHORIZED', providerSessionEnded)
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin

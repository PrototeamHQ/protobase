import { jwtVerify, type JWTPayload } from 'jose'
import { clockToleranceSeconds, signInTokenAlgorithms, type IdTokenVerification } from './sign-in-token'

/** The `typ` of a logout token's header, which an ID token never has (OpenID Connect Back-Channel Logout 1.0). */
export const logoutTokenType = 'logout+jwt'

/** The event a logout token carries in `events`. */
export const backchannelLogoutEvent = 'http://schemas.openid.net/event/backchannel-logout'

/** Where an app takes logout tokens, under its auth base path. */
export const backchannelLogoutPath = '/backchannel-logout'

/** The longest a logout token may live, from `iat` to `exp`, and how long after it was issued it is still taken. */
export const logoutTokenSeconds = 120

/** The claims of a logout token that ends the sessions of one session at the provider. */
export type LogoutClaims = JWTPayload & { iss: string; sid: string; jti: string; exp: number }

/**
 * Why a logout token's verified claims do not end sessions here, or `undefined` when they do: one audience, the app's
 * client id; the logout event in `events`; a `sid` and a `jti`; no `nonce` and no `email`, which only ID tokens carry,
 * so an ID token is never taken for one; and a life of at most `logoutTokenSeconds`, issued no later than now.
 * `jwtVerify` has checked the signature, the issuer, the audience, `exp`, the token's age and its `typ` already.
 */
export const logoutTokenProblem = (payload: JWTPayload, clientId: string, now = Date.now()) => {
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (audience.length !== 1 || audience[0] !== clientId) return 'its audience is not this app alone'
  const events = payload.events
  if (typeof events !== 'object' || events === null || typeof (events as Record<string, unknown>)[backchannelLogoutEvent] !== 'object') return 'it has no logout event'
  if (typeof payload.sid !== 'string' || payload.sid === '') return 'it has no sid'
  if (typeof payload.jti !== 'string' || payload.jti === '') return 'it has no jti'
  if ('nonce' in payload) return 'it has a nonce'
  if ('email' in payload) return 'it has an email, as an ID token does'
  const { iat, exp } = payload
  if (typeof iat !== 'number' || typeof exp !== 'number') return 'it has no iat or exp'
  if (iat > now / 1000 + clockToleranceSeconds) return 'it is issued in the future'
  if (exp - iat > logoutTokenSeconds) return `it lives longer than ${logoutTokenSeconds} seconds`
  return
}

/**
 * The claims of a logout token for the app at `clientId` from the provider `verification` describes, verified against
 * its published keys, or `undefined` when it is none: see `logoutTokenProblem` for what it must be besides a signed JWT
 * of the provider with the header `typ` `logout+jwt`.
 */
export const verifyLogoutToken = async (token: string, verification: IdTokenVerification, clientId: string, now = Date.now()) => {
  try {
    const { payload } = await jwtVerify(token, verification.jwks, {
      issuer: verification.issuer,
      audience: clientId,
      typ: logoutTokenType,
      algorithms: signInTokenAlgorithms(verification.algorithms),
      maxTokenAge: logoutTokenSeconds,
      clockTolerance: clockToleranceSeconds,
      requiredClaims: ['iss', 'aud', 'iat', 'exp', 'jti', 'sid'],
      currentDate: new Date(now),
    })
    return logoutTokenProblem(payload, clientId, now) === undefined ? (payload as LogoutClaims) : undefined
  } catch {
    return
  }
}

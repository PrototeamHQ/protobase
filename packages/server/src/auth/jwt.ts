import type { DpopReplayStore } from 'better-auth/oauth2'
import type { JWTPayload, JWTVerifyGetKey } from 'jose'
import { MissingCredentials, unauthorized } from '../problem'
import { bearerToken } from '../secrets/bearer-token'
import type { Authenticator, Session, TenantValue } from '../types'

export type JwtOptions = {
  /** JWKS endpoint of the identity provider; or pass `keys`, for example `createLocalJWKSet`. */
  jwksUrl?: string | URL
  keys?: JWTVerifyGetKey
  /** The accepted issuer, or several. */
  issuer?: string | string[]
  /** The accepted audience, or several. */
  audience?: string | string[]
  /** Claim holding the roles, an array, or a string separated by spaces or commas. Default `roles`. */
  rolesClaim?: string
  /** A second claim whose roles are added to those of `rolesClaim`, such as an organization membership's. */
  extraRolesClaim?: string
  /** Claim holding the tenant. Default `tenant`. */
  tenantClaim?: string
  /** Accepted signature algorithms. Default: asymmetric ones only, so a token can never be "verified" with a public key used as an HMAC secret. */
  algorithms?: string[]
  /** A fixed tenant (or resolver) used instead of any claim, for single-tenant deployments. */
  tenant?: TenantValue | (() => Promise<TenantValue | undefined>)
  /** The token type its header must name, such as `at+jwt` for an OAuth access token (RFC 9068). Default any. */
  typ?: string
  /**
   * Takes OAuth access tokens bound to a key (DPoP, RFC 9449) as well as bearer ones: the `DPoP` scheme with a proof in
   * the `DPoP` header, made for `url` with the request's method. A bound token works only with a fresh proof from its
   * key, each proof once (`replayStore`); a bearer token is refused with the `DPoP` scheme. Default bearer tokens only:
   * a token bound to a key (`cnf`) is refused, as only a proof of that key may use it (RFC 9449).
   */
  dpop?: { url: string; replayStore: () => Promise<DpopReplayStore> }
  /** Keeps the OAuth client the token was issued to, its `client_id` and `scope`, in the session's `client`. */
  oauthClient?: boolean
}

const asymmetric = ['EdDSA', 'ES256', 'ES384', 'ES512', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512']

const rolesOf = (claim: unknown) => {
  if (typeof claim === 'string') return claim.split(/[\s,]+/).filter(Boolean)
  return Array.isArray(claim) ? claim.filter((role): role is string => typeof role === 'string') : []
}

// The token of `Authorization: Bearer <token>`, or with `dpop` also `DPoP <token>`, with the scheme it came with.
const authorizationOf = (header: string, dpop: typeof import('better-auth/oauth2') | undefined) => {
  if (dpop) {
    const authorization = dpop.parseAccessTokenAuthorization(header)
    if (!authorization || authorization.scheme === 'Unknown' || !authorization.token) throw unauthorized('Send an access token in the Authorization header')
    return authorization
  }
  const token = bearerToken(header)
  if (token === undefined) throw unauthorized('Send a bearer token in the Authorization header')
  return { scheme: 'Bearer' as const, token }
}

const scopesOf = (claim: unknown) => (typeof claim === 'string' ? claim.split(' ').filter(Boolean) : [])

export type JwtVerifyOptions = Pick<JwtOptions, 'jwksUrl' | 'keys' | 'issuer' | 'audience' | 'algorithms' | 'typ'>

/** Verifies a JWT against a JWKS and returns its claims; a token that does not verify is a 401 problem. */
const verifyJwt = (options: JwtVerifyOptions & { clockTolerance?: number }) => {
  let keys = options.keys
  const url = !keys && options.jwksUrl ? new URL(options.jwksUrl) : undefined
  if (!keys && !url) throw new Error('jwtAuthenticator needs jwksUrl or keys')
  return async (token: string) => {
    const { createRemoteJWKSet, errors, jwtVerify } = await import('jose')
    keys ??= createRemoteJWKSet(url!)
    return jwtVerify(token, keys, {
      algorithms: options.algorithms ?? asymmetric,
      clockTolerance: options.clockTolerance,
      ...(options.issuer && { issuer: options.issuer }),
      ...(options.audience && { audience: options.audience }),
      ...(options.typ && { typ: options.typ }),
    }).catch((error: unknown) => {
      if (error instanceof errors.JOSEError) throw unauthorized('The bearer token is invalid or expired')
      throw error
    })
  }
}

export const jwtVerifier = (options: JwtVerifyOptions) => {
  const verify = verifyJwt(options)
  return async (token: string): Promise<JWTPayload> => (await verify(token)).payload
}

/** Like `jwtAuthenticator`, and also returns the verified claims, for an authenticator that checks more of them. */
export const jwtSessions = (options: Omit<JwtOptions, 'dpop'> & { clockTolerance?: number; dpop?: { url: string | ((request: Request) => string); replayStore: () => Promise<DpopReplayStore> } }) => {
  const { rolesClaim = 'roles', tenantClaim = 'tenant' } = options
  const verify = verifyJwt(options)
  return async (request: Request) => {
    const header = request.headers.get('authorization')
    if (header === null) throw new MissingCredentials('Send a bearer token in the Authorization header')
    const dpop = options.dpop ? await import('better-auth/oauth2') : undefined
    const authorization = authorizationOf(header, dpop)
    const { payload, protectedHeader } = await verify(authorization.token)
    if (!options.dpop && payload.cnf !== undefined) throw unauthorized('The token is bound to a key, and this endpoint takes bearer tokens only')
    if (options.dpop && dpop && (authorization.scheme === 'DPoP' || payload.cnf !== undefined)) {
      if (payload.cnf !== undefined && !dpop.getDpopJktFromPayload(payload)) throw unauthorized('The token requires an unsupported proof')
      const { url: target, replayStore } = options.dpop
      const url = typeof target === 'string' ? target : target(request)
      const proofJwt = request.headers.get('dpop') ?? undefined
      await dpop.enforceDpopBinding({ payload, authorization, proofJwt, method: request.method, url, replayStore: { reserve: async (proof) => (await replayStore()).reserve(proof) } }).catch((error: unknown) => {
        if (dpop.isDpopBindingError(error)) throw unauthorized(error.message)
        throw error
      })
    }
    const { sub, [tenantClaim]: tenant, [rolesClaim]: roles } = payload
    const extraRoles = options.extraRolesClaim === undefined ? [] : rolesOf(payload[options.extraRolesClaim])
    if (!sub) throw unauthorized('The bearer token has no subject')
    const claimed = typeof tenant === 'string' || typeof tenant === 'number' ? tenant : undefined
    const tenantValue = options.tenant === undefined ? claimed : typeof options.tenant === 'function' ? await options.tenant() : options.tenant
    const { client_id: clientId, scope } = payload
    const scopes = scopesOf(scope)
    const client = options.oauthClient && typeof clientId === 'string' ? { client: { id: clientId, scopes } } : {}
    const { email } = payload
    const session: Session = { user: { id: sub, roles: [...new Set([...rolesOf(roles), ...extraRoles])], ...(typeof email === 'string' && { email }) }, ...(tenantValue !== undefined && { tenant: tenantValue }), ...client }
    return { payload, session, scopes, typ: protectedHeader.typ, token: authorization.token }
  }
}

/** Verifies `Authorization: Bearer <jwt>` against a JWKS; `sub` is the user id. Without the header, `MissingCredentials`. */
export const jwtAuthenticator = (options: JwtOptions): Authenticator => {
  const sessions = jwtSessions(options)
  return async (request) => (await sessions(request)).session
}

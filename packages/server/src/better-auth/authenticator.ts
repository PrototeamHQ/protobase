import { createHash } from 'node:crypto'
import type { DpopReplayStore } from 'better-auth/oauth2'
import type { Db } from '@protobase/query'
import type { JWTPayload } from 'jose'
import { jwtSessions, type JwtVerifyOptions } from '../auth/jwt'
import { accessTokenSession, outsideClient } from '../auth/token-session'
import { unauthorized } from '../problem'
import type { Authenticator, Membership, Session, TenantValue } from '../types'
import { requireScope, signedStanding } from './access-tokens'
import { claimedIssuer } from './app-tokens'
import { withTrustedApps, type TrustedApp } from './trusted-apps'
import type { AdminAuth } from './create-auth'
import { deviceStanding, deviceVerifier } from './device-standing'
import { cachedKeys, type JwksCacheOptions } from './jwks-cache'
import { apiChallenges } from './oauth-api'
import { allowsGrant, clientPolicies, type Client } from './oauth/client-policy'
import { clientBinding } from './oauth/client-store'
import { extendConnection } from './oauth/connection-session'
import { liveConnection } from './oauth/session-consent'
import { checkMcpGrant } from './mcp/grant-standing'
import { mcpScope } from './mcp/mcp-plugins'
import { noGlobalRole } from './organizations/role-definitions'
import { sessionGlobalRoles, sessionMemberships } from './organizations/session-memberships'
import type { AuthContext, OrganizationRole } from './organizations/store'
import { personalAccessTokenOf, personalAccessTokenSessions } from './personal-access-tokens/token-sessions'
import { checkTokenStanding, checkUserStanding, tokenClaims } from './token-standing'
import { revocationStanding } from './revocations/revocation-standing'
import { checksDatabase } from './revocations/token-checks'
import { keptNames } from './organizations/kept-organizations'
import { tokenOrganization } from './personal-access-tokens/pinned-tokens'
import { storeSqlOf } from './store/store-sql'
import { plainStoreDb, withoutAppPlugins } from './store/store-db'
import { createSingleUse } from '../limits/single-use'
import { dpopReplays } from './dpop-replays'

const tokenHash = (token: string) => createHash('sha256').update(token).digest('base64url')

export type BetterAuthAuthenticatorOptions = {
  /** The Better Auth instance of this process: keys are read from it directly, no HTTP round trip. */
  auth?: AdminAuth
  /** Or its JWKS endpoint, for an API that runs apart from the auth server. Needs `issuer`. */
  jwksUrl?: string | URL
  /**
   * With `jwksUrl` alone, the app's database, whose `limits` schema reserves each DPoP proof once for every process
   * serving the app; MCP and key-bound tokens need it there. With `auth`, the auth store's database does.
   */
  db?: Db
  /** Defaults to the auth instance's `issuer`, its `baseURL`; it is both issuer and audience of its tokens. */
  issuer?: string
  /** The one tenant everyone works in, for an app without organizations; never read from the token. */
  tenant?: TenantValue | (() => Promise<TenantValue | undefined>)
  /** Whether the tokens carry organizations; read from `auth` when given. Needed with `jwksUrl` only. */
  organizations?: boolean
  /** How long the key set is cached; see `cachedKeys`. */
  cache?: JwksCacheOptions
  /** Other Protobase apps whose users this API admits with their own tokens, so their admin apps can draw its resources (see `TrustedApp`). */
  apps?: TrustedApp[]
  /** The audience the tokens must name; default `issuer`, the app's own tokens. */
  audience?: string
}

/** Verifies API access by default. MCP requests its own scope at its exact published address. */
export type BetterAuthAuthenticator = Authenticator & {
  forScope: (...target: ['api'] | ['mcp', string]) => Authenticator
}

/** How the tokens of this Better Auth instance verify: its key set, and its issuer as both issuer and audience. */
export const betterAuthTokens = (options: Pick<BetterAuthAuthenticatorOptions, 'auth' | 'jwksUrl' | 'issuer' | 'cache'>): JwtVerifyOptions & { issuer: string } => {
  const issuer = options.issuer ?? options.auth?.issuer
  if (!issuer) throw new Error('betterAuthAuthenticator needs `issuer` (or an `auth` instance with a baseURL)')
  if (!options.auth && !options.jwksUrl) throw new Error('betterAuthAuthenticator needs `auth` or `jwksUrl`')
  return { ...(options.auth ? { keys: cachedKeys(() => options.auth!.api.getJwks(), options.cache) } : { jwksUrl: options.jwksUrl! }), issuer, audience: issuer }
}

/** One access check for API and MCP. Only the issuer and the signed standing claim select how to verify a JWT. */
export const betterAuthAuthenticator = (options: BetterAuthAuthenticatorOptions): BetterAuthAuthenticator => {
  const tokens = betterAuthTokens(options)
  const { issuer } = tokens
  const organizations = options.organizations ?? Boolean(options.auth?.organizations)
  const { auth, db, tenant } = options
  // While organizations are off after being on, only the pinned organization's members and tokens work.
  const pinOf = async () => (auth && !organizations ? (await auth.pinnedOrganization())?.id : undefined)
  const context = () => auth!.$context as unknown as Promise<AuthContext>
  const personal = auth?.personalAccessTokens && {
    prefix: auth.personalAccessTokens.prefix,
    sessionOf: personalAccessTokenSessions({
      prefix: auth.personalAccessTokens.prefix, context, organizations, tenant,
      pinned: organizations ? undefined : {
        pin: auth.pinnedOrganization,
        organizationOf: (store, id) => tokenOrganization(storeSqlOf(store), keptNames(auth.names), id),
      },
    }),
  }

  const replaysDb = auth ? () => plainStoreDb(auth) : db && (() => withoutAppPlugins(db, 'the DPoP proofs of every organization are in one table'))
  let store: DpopReplayStore | undefined
  const replayStore = replaysDb && (async () => (store ??= dpopReplays(createSingleUse()(replaysDb()))))

  // The proxy may terminate TLS. Only the configured host (including its port) selects a public origin.
  const origins = new Map((auth?.origins ?? [issuer]).map((value) => {
    const { host, origin } = new URL(value)
    return [host, origin]
  }))
  const apiProofUrl = (request: Request) => {
    const { host, pathname } = new URL(request.url)
    const origin = origins.get(host)
    if (!origin) throw unauthorized('Unknown API host')
    return origin + pathname
  }

  type Standing = (context: AuthContext, payload: JWTPayload, session: Session) => Promise<{ signIn?: Session['signIn']; organizationRole?: OrganizationRole; extend?: () => Promise<void> }>
  // Against the revocations, unless `auth.tokens` asks the store for the token's roles, or the token or the store
  // leaves the revocations unable to tell (`revocationStanding`); the store also while organizations are off after
  // being on, as the pinned organization's members are not followed by them.
  const ownStanding: Standing = async (context, payload, session) => {
    const claims = tokenClaims(payload, session.user.roles, organizations ? session.tenant : undefined)
    const pin = await pinOf()
    const tokens = auth?.tokens
    const trusted = tokens && pin === undefined && !checksDatabase(tokens, session.user.roles) ? await revocationStanding(tokens.revocations, context, payload, claims, organizations) : undefined
    return trusted ?? checkTokenStanding(context, claims, organizations, undefined, pin)
  }
  const policies = auth?.mcp && clientPolicies({ mcp: auth.mcp, api: auth.oauthApi, openId: auth.mcp.openId })
  // A standalone MCP grant outlives the authorizing session. A shared issuer requires both the
  // session and the particular consent that issued this token, even after the client reconnects.
  const grantStanding: Standing = async (context, payload, session) => {
    if (!policies || !session.client || typeof payload.aud !== 'string') throw unauthorized('The access token needs one resource and a client')
    const clientId = session.client.id
    const client = await context.adapter.findOne<Client>({ model: 'oauthClient', where: [{ field: 'clientId', value: clientId }] })
    const policy = client && policies.resolve(client)
    if (!policy || !allowsGrant(policy, 'authorization_code', session.client.scopes, [payload.aud])) throw unauthorized('The client no longer has this access')
    let extend: (() => Promise<void>) | undefined
    if (policies.combined) {
      if (typeof payload.sid !== 'string' || typeof payload.consent_id !== 'string') throw unauthorized('The token needs a live connection')
      const connection = { clientId, userId: payload.sub!, sessionId: payload.sid, binding: clientBinding(client, true), resource: payload.aud, scopes: session.client.scopes, choices: Boolean(policies.connectPageSection) }
      if (!await liveConnection(context, connection, 'id', payload.consent_id)) throw unauthorized('The connection ended')
      session.client.consentId = payload.consent_id
      extend = () => extendConnection(context, connection.sessionId, connection.userId)
    } else {
      if (payload.consent_id !== undefined) throw unauthorized('The connection requires its own session')
      await checkMcpGrant(context.adapter, { userId: payload.sub!, clientId, issuedAt: payload.iat })
    }
    const { sessionId: _, ...claims } = tokenClaims(payload, session.user.roles, organizations ? session.tenant : undefined)
    const organizationRole = await checkUserStanding(context, claims, organizations, undefined, await pinOf())
    return { ...(organizationRole && { organizationRole }), ...(extend && { extend }) }
  }

  const standing = { session: ownStanding, host: ownStanding, grant: grantStanding }
  const app = options.audience ?? issuer
  const devices = new Map(auth?.mcpDevices?.map((device) => [device.issuer, device]))
  if (devices.has(issuer)) throw new Error('An MCP device must use a separate sign-in provider')

  const forScope: BetterAuthAuthenticator['forScope'] = (...[scope, resource]) => {
    if (scope === 'mcp' && !replayStore) throw new Error('betterAuthAuthenticator with `jwksUrl` alone needs `db` for MCP')
    // Keep other MCP addresses out of the verifier even though they have the same scope.
    // The API and MCP still recognize each other's grants to report insufficient scope.
    const audiences = [resource ?? app]
    const direct = scope === 'api' || resource === auth?.mcp?.resource
    if (scope === 'api') audiences.push(...(policies?.external?.resources ?? []))
    else if (auth) {
      if (direct) audiences.push(app)
      if (auth.oauthApi) audiences.push(auth.oauthApi.resource)
    }
    const signed = jwtSessions({
      ...tokens, audience: audiences, tenant, oauthClient: true, rolesClaim: 'role',
      ...(organizations && { tenantClaim: 'org', extraRolesClaim: 'app_roles' }),
      ...(replayStore && { dpop: { url: resource ?? apiProofUrl, replayStore } }),
    })

    const verify = async (request: Request) => {
      if (auth && scope === 'mcp' && (!resource || policies?.external?.resourceScopes.get(resource) !== mcpScope)) throw unauthorized('Unknown MCP resource')
      const opaque = direct && personal && personalAccessTokenOf(request, personal.prefix)
      if (personal && opaque) return { ...await personal.sessionOf(opaque), token: opaque }
      const device = direct && devices.size ? devices.get(claimedIssuer(request) ?? '') : undefined
      const verifySignature = device ? deviceVerifier(await context(), device) : signed
      const { payload, session, scopes, typ, token } = await verifySignature(request)
      const owner = signedStanding(payload, typ, app, device)
      if (owner === 'device') {
        const local = await deviceStanding(await context(), auth!, device!.provider, payload, tenant)
        return { ...local, token, scopes }
      }
      if (scope === 'mcp' && owner === 'host' && session.client) {
        session.client.hostTokenHash = tokenHash(token)
      }
      if (auth) {
        const { signIn, organizationRole, extend } = await standing[owner](await context(), payload, session)
        if (signIn) session.signIn = signIn
        if (organizationRole && session.tenant !== undefined) session.organization = { id: session.tenant, role: organizationRole }
        if (extend) return { session, token, scopes, extend }
      }
      return { session, token, scopes }
    }

    const check: Authenticator = async (request) => {
      const verified = await verify(request)
      const { session, scopes, token } = verified
      requireScope(scopes, scope, request)
      if (scope === 'mcp' && 'extend' in verified) await verified.extend()
      if (session.accessToken) {
        session.client = { id: accessTokenSession(session.accessToken.id), scopes: [scope], expiresAt: session.accessToken.expiresAt }
      } else if (scope === 'mcp' && !session.client) {
        // An unnamed host token has its own approval identity. Never put the secret itself in a client id.
        session.client = { id: `host-token:${tokenHash(token)}`, scopes: [mcpScope] }
      }
      if (organizations) {
        const { user } = session
        user.roles = user.roles.filter((role) => role !== noGlobalRole)
        if (session.tenant !== undefined) session.organization ??= { id: session.tenant }
        // A client's grant only covers the organization in which the user allowed it.
        if (auth && !outsideClient(session)) {
          let memberships: Promise<Membership[]> | undefined
          session.memberships = async () => (memberships ??= context().then((store) => sessionMemberships(store, String(user.id), user.roles)))
          // A personal access token belongs to one organization, so it never reads every one, whatever its role is granted
          let globals: Promise<string[]> | undefined
          if (!session.accessToken) session.globalRoles = async () => (globals ??= context().then((store) => sessionGlobalRoles(store, String(user.id), user.roles)))
        }
      }
      return session
    }
    return scope === 'api' ? apiChallenges(withTrustedApps(check, issuer, options.apps ?? []), auth?.oauthApi) : check
  }
  return Object.assign(forScope('api'), { forScope })
}

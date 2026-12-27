import type { OAuthProviderExtension } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'
import { matchesAudience } from './audience-patterns'
import { sidClaim } from '../session-sign-in'
import { deviceNameClaim, deviceNameOf, grantSubject, resignedIdToken, signIdToken } from './grant-subjects'
import { idTokenClaims } from './id-token-claims'
import { liveSession } from '../oauth/session-consent'
import { allowsGrant, type ClientPolicies } from '../oauth/client-policy'
import { idTokenSeconds, openIdScopes, tokenExchangeGrant, type Subject } from './openid-provider-options'
import { recordAudience } from './session-audiences'
import { addressSubject, sessionSid } from './session-ids'

export const accessTokenType = 'urn:ietf:params:oauth:token-type:access_token'
export const idTokenType = 'urn:ietf:params:oauth:token-type:id_token'

type GrantInput = Parameters<NonNullable<OAuthProviderExtension['grants']>[string]>[0]

type StoredAccessToken = { scopes: string[]; resources?: string[] | null; clientId?: string | null; userId?: string | null; authorizationCodeId?: string | null; sessionId?: string | null }

type ExchangeUser = { id: string; email: string; emailVerified: boolean; name?: string | null; image?: string | null; banned?: boolean | null }

const refused = (error: string, description: string) => new APIError('BAD_REQUEST', { error, error_description: description })

/** What an exchange request asks for, or why it is refused: an access token of the caller's in, an ID token for `audience` out. */
export const exchangeRequest = (body: Record<string, unknown>) => {
  const { subject_token: subjectToken, subject_token_type: subjectType, requested_token_type: requestedType, audience } = body
  if (body.resource !== undefined) return { problem: refused('invalid_target', 'the token exchange takes no resource') }
  if (body.scope !== undefined) return { problem: refused('invalid_scope', 'the token exchange takes no scope') }
  if (subjectType !== accessTokenType) return { problem: refused('invalid_request', `subject_token_type must be ${accessTokenType}`) }
  if (requestedType !== idTokenType) return { problem: refused('invalid_request', `requested_token_type must be ${idTokenType}`) }
  if (typeof subjectToken !== 'string' || !subjectToken) return { problem: refused('invalid_request', 'subject_token is required') }
  if (typeof audience !== 'string' || !audience) return { problem: refused('invalid_target', 'audience must name one client or origin') }
  return { subjectToken, audience }
}

/** Why the person behind the caller's access token gets no ID token, or `undefined` when they get one. */
export const subjectProblem = (user: Pick<ExchangeUser, 'banned' | 'emailVerified'> | null) => {
  if (!user) return 'the person is gone'
  if (user.banned) return 'the person is banned'
  if (user.emailVerified !== true) return 'the address is not verified'
  return undefined
}

// The answer of RFC 8693, not the provider's token set: the issued token is in `access_token`, and it is no bearer token.
const exchanged = (idToken: string) => ({ access_token: idToken, issued_token_type: idTokenType, token_type: 'N_A', expires_in: idTokenSeconds }) as never

// The subject of the person the access token acts for, as `subject` names it.
const subjectOf = async (subject: Subject, user: ExchangeUser, stored: StoredAccessToken) => {
  if (subject === 'grant') return grantSubject(stored.authorizationCodeId!)
  if (subject === 'address') return addressSubject(user.email)
  return user.id
}

/**
 * An ID token for an origin of `audiences`, signed with the app's keys, as the provider signs its own. An origin has
 * no client record, which every token the provider stores must point at, so `issueTokens` cannot mint for it; this
 * issues the ID token alone, with the claims the provider's carry, `extra`, and a `jti` of its own.
 */
const originIdToken = async (ctx: GrantInput['ctx'], user: ExchangeUser, audience: string, sub: string, extra: Record<string, unknown>) => {
  const iat = Math.floor(Date.now() / 1000)
  return signIdToken(ctx, { sub, aud: audience, iat, exp: iat + idTokenSeconds, jti: crypto.randomUUID(), ...idTokenClaims({ user, scopes: openIdScopes }), ...extra })
}

/**
 * The token exchange (RFC 8693) for a client the operator or the config let exchange, such as a phone
 * app signed in once: it posts its own access token as `subject_token` and, as `audience`, another client the operator
 * registered or the config declares, or an origin one of `audiences` stands for, and gets an ID token for it alone,
 * living `idTokenSeconds`, with no browser and no consent. The subject is always the person the access token acts for, by their id or, with `subject` `grant`,
 * the subject of the caller's grant (`grantSubject`), or with `address` that of their address (`addressSubject`), and
 * the token must be a live access token of this provider issued to the caller itself. The ID token carries `sid`, the
 * caller's session here as the audience sees it (`sessionSid`), when the access token has one. A `device_name` the
 * caller passes goes in the ID token as `device_name`, cut to `deviceNameLength`, and onto the caller's session here,
 * so the person's own devices list names it. An origin is noted against that session (`recordAudience`), which its
 * back-channel logout reaches. Anything else is refused. For a registered client the provider
 * issues the ID token, and the access token it mints with it is deleted at once, so only the ID token leaves; for an
 * origin, `originIdToken` does.
 */
export const exchangeIdToken = (policies: ClientPolicies, subject: Subject = 'user') => async ({ ctx, provider }: GrantInput) => {
  const request = exchangeRequest((ctx.body ?? {}) as Record<string, unknown>)
  if ('problem' in request) throw request.problem
  const { client: caller } = await provider.authenticateClient({ requireCredentials: false })
  const policy = policies.resolve(caller)
  if (!policy?.identity || !policy.grantTypes.includes(tokenExchangeGrant)) throw refused('unauthorized_client', 'client may not exchange tokens')

  const stored = await ctx.context.adapter.findOne<StoredAccessToken>({ model: 'oauthAccessToken', where: [{ field: 'token', value: await provider.hashToken(request.subjectToken, 'access_token') }] })
  if (!stored?.userId || stored.clientId !== caller.clientId || !allowsGrant(policy, tokenExchangeGrant, stored.scopes, stored.resources ?? [])) throw refused('invalid_grant', 'subject_token is not an access token of this client')
  if (policies.combined && (!stored.sessionId || !await liveSession(ctx.context.adapter, stored.userId, stored.sessionId))) throw refused('invalid_grant', 'subject_token has no live session')
  // Expired, revoked, or its session ended: the provider refuses it, and so does the exchange.
  try {
    await provider.requireActiveAccessToken(request.subjectToken, caller.clientId)
  } catch {
    throw refused('invalid_grant', 'subject_token is not active')
  }

  if (policies.external?.resources.includes(request.audience)) throw refused('invalid_target', 'an MCP resource is not a sign-in audience')
  const origin = matchesAudience(policies.audiences, request.audience)
  const target = origin ? undefined : await provider.getClient(request.audience)
  const destination = target && policies.resolve(target)
  if (!origin && (!destination?.identity || destination.clientId === caller.clientId || !openIdScopes.every((scope) => destination.scopes.includes(scope)))) {
    throw refused('invalid_target', 'audience is not another client or an origin of this provider')
  }
  const user = await ctx.context.internalAdapter.findUserById(stored.userId)
  const problem = subjectProblem(user as ExchangeUser | null)
  if (problem) throw refused('invalid_grant', problem)
  if (subject === 'grant' && !stored.authorizationCodeId) throw refused('invalid_grant', 'subject_token belongs to no sign-in')
  const sub = await subjectOf(subject, user as ExchangeUser, stored)
  const device = deviceNameOf((ctx.body as Record<string, unknown> | undefined)?.device_name)
  const sid = stored.sessionId ? await sessionSid(request.audience, stored.sessionId) : undefined
  const extra = { ...(sid && { [sidClaim]: sid }), ...(device && { [deviceNameClaim]: device }) }
  if (device && stored.sessionId) await ctx.context.adapter.update({ model: 'session', where: [{ field: 'id', value: stored.sessionId }], update: { deviceName: device } })
  if (origin) {
    // The origin is noted against the session, so the session's end signs the person out there (`backchannelLogoutPlugin`).
    if (stored.sessionId) await recordAudience(ctx.context, stored.sessionId, { audience: request.audience, subject: sub })
    return exchanged(await originIdToken(ctx, user as ExchangeUser, request.audience, sub, extra))
  }

  const issued = await provider.issueTokens({ client: target!, scopes: openIdScopes, user: user! })
  await ctx.context.adapter.deleteMany({ model: 'oauthAccessToken', where: [{ field: 'token', value: await provider.hashToken(issued.access_token, 'access_token') }] })
  if (!issued.id_token) throw new APIError('INTERNAL_SERVER_ERROR', { error: 'server_error', error_description: 'no ID token was issued' })
  return exchanged(subject !== 'user' || Object.keys(extra).length > 0 ? await resignedIdToken(ctx, issued.id_token, sub, extra) : issued.id_token)
}

/** The provider extension with the exchange grant. */
export const tokenExchange = (policies: ClientPolicies, subject: Subject = 'user'): OAuthProviderExtension => ({ grants: { [tokenExchangeGrant]: exchangeIdToken(policies, subject) } })

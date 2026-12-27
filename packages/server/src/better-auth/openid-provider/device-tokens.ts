import type { AdminAuth } from '../create-auth'
import { deviceTokenSeconds } from '../access-tokens'
import type { AuthContext } from '../organizations/store'
import { revocationClaims } from '../revocations/revocation-claims'
import { missingSetup } from '../sign-in-setup'
import { storeSqlOf } from '../store/store-sql'
import { matchesAudience } from './audience-patterns'
import { deviceNameOf, grantSubject } from './grant-subjects'
import { signProviderToken } from './provider-tokens'
import { recordAudience } from './session-audiences'
import { sessionSid } from './session-ids'
import { originIdTokenClaims } from './token-exchange'

export type DeviceTokenOptions = {
  /** The provider's live session and its owner, read by the server from the authorized connection. */
  sessionId: string
  userId: string
  /** A stable, server-assigned id unique to this connection, kept across renewals. */
  connectionId: string
  /** The receiving app's exact origin, allowed by the provider's audiences. */
  audience: string
  deviceName?: string
}

/**
 * Server only. Sign in a connection once with an ID token, then issue short-lived MCP access tokens for it.
 * The provider authorizes the connection before each call. Both tokens name the same device and logout session.
 */
export const issueDeviceToken = async (auth: AdminAuth, options: DeviceTokenOptions, kind: 'sign-in' | 'access') => {
  const { sessionId, userId, connectionId, audience } = options
  if (typeof connectionId !== 'string' || !connectionId || !matchesAudience(auth.deviceAudiences, audience)) throw new Error('A device needs a connection and an allowed app origin')
  const context = (await auth.$context) as unknown as AuthContext
  const { user, claims } = await revocationClaims({ store: storeSqlOf(context), adapter: context.adapter }, { id: sessionId, userId }, deviceTokenSeconds)
  if (claims.act || user.emailVerified !== true || (await missingSetup(context, user, { mail: auth.mail, defaultPolicy: auth.signInPolicy })).length) {
    throw new Error('Finish signing in at the provider before connecting a device')
  }
  const sub = await grantSubject(JSON.stringify([userId, connectionId]))
  const sid = await sessionSid(audience, sessionId)
  await auth.api.ensureSigningKey()
  if (kind === 'sign-in') {
    const device = deviceNameOf(options.deviceName)
    await recordAudience(context, sessionId, { audience, subject: sub })
    const payload = originIdTokenClaims(user, audience, sub, { sid, ...(device && { device_name: device }), iat: claims.iat, exp: claims.exp })
    return signProviderToken(context, payload, 'JWT')
  }
  return signProviderToken(context, {
    sub, sid, aud: audience, iat: claims.iat, exp: claims.exp, email: user.email.toLowerCase(), standing: 'device', scope: 'mcp',
  }, 'at+jwt')
}

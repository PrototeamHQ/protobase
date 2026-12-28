import type { JWTPayload } from 'jose'
import { jwtSessions } from '../auth/jwt'
import { forbidden, unauthorized } from '../problem'
import type { Session, TenantValue } from '../types'
import type { AdminAuth } from './create-auth'
import { isEndedSid } from './ended-sids'
import type { AuthContext } from './organizations/store'
import { extendDeviceSession, liveDeviceSession } from './platform-device-store'
import { readSignInPolicy } from './policy-store'
import { setupRequired } from './sign-in-enforcement'
import { effectiveSignInPolicy, needsTwoFactorSetup } from './sign-in-policy'
import { clockToleranceSeconds, signInTokenAlgorithms, type IdTokenVerification } from './sign-in-token'
import { strongSignInAt } from './strong-sign-ins'
import { bannedNow, heldWhere, revoked } from './token-standing'

type DeviceIssuer = AdminAuth['mcpDevices'][number]

/** Use only the configured provider's discovery, exactly as for token sign-in. */
export const deviceVerifier = (context: AuthContext, { issuer, provider, clientId }: DeviceIssuer) => {
  const providers = context.socialProviders as { id: string; idToken?: IdTokenVerification | { verify: unknown } }[]
  const keys = providers.find(({ id }) => id === provider)?.idToken
  if (!keys || 'verify' in keys || keys.issuer !== issuer) throw unauthorized('The device issuer is unavailable')
  return jwtSessions({ keys: keys.jwks, issuer, audience: clientId, clockTolerance: clockToleranceSeconds, algorithms: signInTokenAlgorithms(keys.algorithms) })
}

type DeviceUser = {
  id: string
  email: string
  banned?: boolean | null
  banExpires?: Date | null
  role?: string | null
  twoFactorEnabled?: boolean | null
}

/** Only the role saved at sign-in may act. Losing all but one role must not complete an abandoned choice. */
export const deviceRole = (held: readonly string[], active: string | null) => {
  if (!held.length) throw revoked()
  if (!active) throw forbidden('device-role-required', 'Choose a role for this device at the provider.')
  if (!held.includes(active)) throw revoked()
  return active
}

/** Resolve every permission locally. A setup session stays insufficient even if another device finishes setup. */
export const deviceStanding = async (context: AuthContext, auth: AdminAuth, provider: string, payload: JWTPayload, tenant?: TenantValue | (() => Promise<TenantValue | undefined>)) => {
  const identity = { provider, subject: payload.sub!, sid: payload.sid as string }
  const organizations = Boolean(auth.organizations)
  const matched = await liveDeviceSession(context, identity, organizations)
  if (!matched || await isEndedSid(context, provider, identity.sid)) throw unauthorized('Sign the device in again at the provider')
  const user = await context.adapter.findOne<DeviceUser>({ model: 'user', where: [{ field: 'id', value: matched.userId }] })
  if (!user || bannedNow(user, new Date())) throw revoked()

  const policy = effectiveSignInPolicy((await readSignInPolicy(context.adapter, auth.signInPolicy)).policy, auth)
  if (policy.platformSignIn === 'forbidden') throw revoked()
  // A passkey requirement already rules out platform sign-in. Only the second step can still need setup.
  if (needsTwoFactorSetup(policy, user.twoFactorEnabled)) throw forbidden('sign-in-setup-required', setupRequired.message)
  if (user.twoFactorEnabled && !(await strongSignInAt(context.internalAdapter, matched.id))) throw unauthorized('Sign in again and complete the second step for this device')

  const organizationId = matched.organizationId ?? undefined
  const pin = organizations ? undefined : (await auth.pinnedOrganization())?.id
  const held = await heldWhere(context, user, organizations, organizationId, pin)
  if (!held) throw revoked()
  const role = deviceRole(held.roles, matched.activeRole)
  const session: Session = {
    user: { id: user.id, email: user.email, roles: [role] },
    client: { id: `device:${matched.accountId}`, scopes: ['mcp'], device: true, deviceSession: matched.id, expiresAt: payload.exp! + clockToleranceSeconds },
    tenant: organizations ? organizationId : typeof tenant === 'function' ? await tenant() : tenant,
  }
  if (organizationId) session.organization = { id: organizationId, role: held.organizationRole }
  return { session, extend: () => extendDeviceSession(context, matched) }
}

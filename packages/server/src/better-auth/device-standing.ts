import type { JWTPayload } from 'jose'
import { jwtSessions } from '../auth/jwt'
import { forbidden, unauthorized } from '../problem'
import type { Session, TenantValue } from '../types'
import { currentDemand } from './authorize-device/current-demand'
import { deviceRecord, linkSeconds, moveDevice } from './authorize-device/device-records'
import type { AdminAuth } from './create-auth'
import { isEndedSid } from './ended-sids'
import type { AuthContext } from './organizations/store'
import { extendDeviceSession, liveDeviceSession } from './platform-device-store'
import { setupRequired } from './sign-in-enforcement'
import { clockToleranceSeconds, signInTokenAlgorithms, type IdTokenVerification } from './sign-in-token'
import { bannedNow, revoked } from './token-standing'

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

/**
 * Resolve every permission locally, and ask of the device what the app asks now: while it needs the person, only what
 * they authorized the device for on the app's own page counts, never how its session began. One that no longer answers
 * it is ended, so undoing the change does not bring it back.
 */
export const deviceStanding = async (context: AuthContext, auth: AdminAuth, provider: string, payload: JWTPayload, tenant?: TenantValue | (() => Promise<TenantValue | undefined>)) => {
  const identity = { provider, subject: payload.sub!, sid: payload.sid as string }
  const organizations = Boolean(auth.organizations)
  const matched = await liveDeviceSession(context, identity, organizations)
  if (!matched || await isEndedSid(context, provider, identity.sid)) throw unauthorized('Sign the device in again at the provider')
  const user = await context.adapter.findOne<DeviceUser>({ model: 'user', where: [{ field: 'id', value: matched.userId }] })
  if (!user || bannedNow(user, new Date())) throw revoked()

  const organizationId = matched.organizationId ?? undefined
  const app = { mail: auth.mail, signInPolicy: auth.signInPolicy, organizations, pinned: auth.pinnedOrganization }
  const { policy, held, missing, needed, grantStands, grantEnds } = await currentDemand(context, app, user, organizationId)
  if (policy.platformSignIn === 'forbidden') throw revoked()
  if (missing.length > 0) throw forbidden('sign-in-setup-required', setupRequired.message)
  const { generation, grant } = await deviceRecord(context, matched.accountId)
  // One given for another organization is for the device's next sign-in, which works there.
  if (grant && grant.organizationId === organizationId && (await grantEnds(grant))) await moveDevice(context, matched.accountId, generation, linkSeconds)
  if (needed && !(await grantStands(grant))) throw unauthorized('Authorize this device in the app again')
  // A session the device has already goes on with the role the person just chose for it.
  const role = needed ? grant!.role : matched.activeRole
  if (!role || !held?.roles.includes(role)) throw revoked()
  const session: Session = {
    user: { id: user.id, email: user.email, roles: [role] },
    client: { id: `device:${matched.accountId}`, scopes: ['mcp'], device: true, deviceSession: matched.id, expiresAt: payload.exp! + clockToleranceSeconds },
    tenant: organizations ? organizationId : typeof tenant === 'function' ? await tenant() : tenant,
  }
  if (organizationId) session.organization = { id: organizationId, role: held.organizationRole }
  return { session, extend: () => extendDeviceSession(context, matched) }
}

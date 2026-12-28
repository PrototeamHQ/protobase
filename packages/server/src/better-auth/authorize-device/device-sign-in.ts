import { authorizeLink } from '@protobase/schema'
import { APIError } from 'better-auth/api'
import type { AuthContext } from '../organizations/store'
import { deviceNameOf, deviceSignedOut } from '../platform-devices'
import { roleNotHeld } from '../roles/roles-plugin'
import type { SignInRefusal } from '../sign-in-enforcement'
import { currentDemand, type DeviceApp, type DeviceUser } from './current-demand'
import { saveLink } from './device-links'
import { deviceRecord, keepGeneration, linkSeconds, moveDevice } from './device-records'

/** Whether a token sign-in asks for a link where the app needs the person: a provider's server does, a phone does not. */
export const asksForLink = (path: string | undefined, body: unknown, providers: string[]) => {
  const { provider, deviceLink } = (body ?? {}) as { provider?: unknown; deviceLink?: unknown }
  return path === '/sign-in/social' && deviceLink === true && providers.includes(provider as string)
}

type Device = { provider: { provider: string; name: string }; subject: string; idToken: string }
type Session = { token: string; activeOrganizationId?: string | null }

/**
 * Decides on the session a device's token just started, for a provider's server that asked for a link. It stands, with
 * its role, when the app needs nothing of the person or what they authorized still answers what it asks
 * (`{ signedIn: true }`). Otherwise it ends, and the answer is the link to the app's own page (`{ url }`).
 */
export const signInOrLink = async (context: AuthContext, app: DeviceApp, { provider, subject, idToken }: Device, session: Session, user: DeviceUser) => {
  const end = async () => {
    await context.internalAdapter.deleteSession(session.token)
    context.setNewSession(null)
  }
  const refuse = async (refusal: SignInRefusal): Promise<never> => {
    await end()
    throw new APIError('FORBIDDEN', refusal)
  }
  const account = await context.internalAdapter.findAccountByKey({ providerId: provider.provider, accountId: subject })
  if (!account) return refuse(deviceSignedOut)

  // The device stays in the organization it was authorized for, wherever the person last worked.
  let { generation, grant } = await deviceRecord(context, account.id)
  let organizationId = grant ? grant.organizationId : (session.activeOrganizationId ?? undefined)
  let demand = await currentDemand(context, app, user, organizationId)
  if (grant && (demand.missing.length > 0 || (await demand.grantEnds(grant)))) {
    generation = (await moveDevice(context, account.id, generation, linkSeconds)) ?? (await deviceRecord(context, account.id)).generation
    grant = undefined
    organizationId = session.activeOrganizationId ?? undefined
    demand = await currentDemand(context, app, user, organizationId)
  }
  const { held, missing, needed } = demand
  if (!held?.roles.length) return refuse(roleNotHeld)

  if (missing.length === 0 && (!needed || grant)) {
    const role = needed ? grant!.role : held.roles[0]
    await context.internalAdapter.updateSession(session.token, { activeRole: role, ...(app.organizations && { activeOrganizationId: organizationId ?? null }) })
    return { signedIn: true as const }
  }
  await end()
  await keepGeneration(context, account.id, generation)
  const secret = await saveLink(context, { accountId: account.id, userId: user.id, ...(organizationId && { organizationId }), device: deviceNameOf(idToken) ?? provider.name, generation })
  return { url: authorizeLink(new URL(context.baseURL).origin, secret) }
}

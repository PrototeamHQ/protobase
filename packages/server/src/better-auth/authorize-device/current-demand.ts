import type { AuthContext } from '../organizations/store'
import { readSignInPolicy } from '../policy-store'
import { deviceSignInPolicy, type SignInPolicy } from '../sign-in-policy'
import { heldWhere } from '../token-standing'
import { deviceDemand, isEnough, type DeviceProof } from './device-demand'
import type { DeviceGrant } from './device-records'

/** What of the app decides on a device: whether it has mail, its default policy, and where its people work. */
export type DeviceApp = {
  mail: boolean
  signInPolicy: SignInPolicy
  organizations: boolean
  /** The organization everyone works in while organizations are off after being on. */
  pinned: () => Promise<{ id: string } | undefined>
}

export type DeviceUser = { id: string; role?: string | null; lastRole?: string | null; twoFactorEnabled?: boolean | null; banned?: boolean | null; banExpires?: Date | null }

/** The id of the person's authenticator app, which setting up another changes; none when their codes come by email. */
export const authenticatorOf = async ({ adapter }: Pick<AuthContext, 'adapter'>, userId: string) => {
  const app = await adapter.findOne<{ id: string; verified?: boolean | null }>({ model: 'twoFactor', where: [{ field: 'userId', value: userId }] })
  return app && app.verified !== false ? app.id : undefined
}

/** What the person proved it was them with, and the passkey or authenticator app of it. */
export type DeviceProven = Pick<DeviceGrant, 'proof' | 'factor'>

const factorStands = async (context: AuthContext, userId: string, { proof, factor }: DeviceProven) => {
  if (proof === 'session') return true
  if (proof === 'second-step') return (await authenticatorOf(context, userId)) === factor
  return factor !== undefined && (await context.adapter.count({ model: 'passkey', where: [{ field: 'id', value: factor }, { field: 'userId', value: userId }] })) > 0
}

/**
 * What the app asks for a device of `user` in `organizationId` now, with the roles held there, read anew each time:
 * `held` is `undefined` for someone who may not work there. `takes` tells whether a kind of proof is enough and
 * allowed, and `proves` whether what they proved is, with a passkey or authenticator they still have. `grantStands`
 * tells whether what the person authorized still answers it: with proof it takes, for a role they still hold there, in
 * the same membership. `grantEnds` tells whether it is over for good: it no longer stands, or while nothing is asked,
 * its role or membership is gone or its passkey forbidden.
 */
export const currentDemand = async (context: AuthContext, app: DeviceApp, user: DeviceUser, organizationId: string | undefined) => {
  const policy = deviceSignInPolicy((await readSignInPolicy(context.adapter, app.signInPolicy)).policy, app)
  const pin = app.organizations ? undefined : (await app.pinned())?.id
  const held = await heldWhere(context, user, app.organizations, organizationId, pin)
  const passkeys = policy.passkey === 'required' ? await context.adapter.count({ model: 'passkey', where: [{ field: 'userId', value: user.id }] }) : 0
  const { missing, needed } = deviceDemand(policy, { twoFactor: Boolean(user.twoFactorEnabled), passkeys, roles: held?.roles ?? [] })
  const allowed = (proof: DeviceProof) => proof !== 'passkey' || policy.passkey !== 'forbidden'
  const takes = (proof: DeviceProof) => needed !== undefined && isEnough(proof, needed) && allowed(proof)
  const proves = async (proven: DeviceProven) => takes(proven.proof) && (await factorStands(context, user.id, proven))
  const holdsRole = ({ role, membership }: DeviceGrant) => Boolean(held?.roles.includes(role)) && (membership === undefined || membership === held?.membership)
  const grantStands = async (grant: DeviceGrant | undefined): Promise<boolean> =>
    grant !== undefined && grant.organizationId === organizationId && holdsRole(grant) && (await proves(grant))
  const grantEnds = async (grant: DeviceGrant) => (needed ? !(await grantStands(grant)) : !allowed(grant.proof) || !holdsRole(grant))
  return { policy, held, missing, needed, takes, proves, grantStands, grantEnds }
}

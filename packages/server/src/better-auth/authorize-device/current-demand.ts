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

const factorStands = async (context: AuthContext, userId: string, { proof, factor }: DeviceGrant) => {
  if (proof === 'session') return true
  if (proof === 'second-step') return (await authenticatorOf(context, userId)) === factor
  return factor !== undefined && (await context.adapter.count({ model: 'passkey', where: [{ field: 'id', value: factor }, { field: 'userId', value: userId }] })) > 0
}

/**
 * What the app asks for a device of `user` in `organizationId` now, with the roles held there, read anew each time:
 * `held` is `undefined` for someone who may not work there. `takes` tells whether a proof is enough, and of a kind the
 * app allows. `grantStands` tells whether what the person authorized still answers it: with proof it takes, a passkey or
 * authenticator they still have, and a role they still hold there. `grantEnds` tells whether it is over for good: it no
 * longer stands, or its role is gone or its passkey forbidden while nothing is asked.
 */
export const currentDemand = async (context: AuthContext, app: DeviceApp, user: DeviceUser, organizationId: string | undefined) => {
  const policy = deviceSignInPolicy((await readSignInPolicy(context.adapter, app.signInPolicy)).policy, app)
  const pin = app.organizations ? undefined : (await app.pinned())?.id
  const held = await heldWhere(context, user, app.organizations, organizationId, pin)
  const passkeys = policy.passkey === 'required' ? await context.adapter.count({ model: 'passkey', where: [{ field: 'userId', value: user.id }] }) : 0
  const { missing, needed } = deviceDemand(policy, { twoFactor: Boolean(user.twoFactorEnabled), passkeys, roles: held?.roles ?? [] })
  const allowed = (proof: DeviceProof) => proof !== 'passkey' || policy.passkey !== 'forbidden'
  const takes = (proof: DeviceProof) => needed !== undefined && isEnough(proof, needed) && allowed(proof)
  const grantStands = async (grant: DeviceGrant | undefined): Promise<boolean> =>
    grant !== undefined && takes(grant.proof) && grant.organizationId === organizationId && Boolean(held?.roles.includes(grant.role)) && (await factorStands(context, user.id, grant))
  const grantEnds = async (grant: DeviceGrant) => (needed ? !(await grantStands(grant)) : !allowed(grant.proof) || !held?.roles.includes(grant.role))
  return { policy, held, missing, needed, takes, grantStands, grantEnds }
}

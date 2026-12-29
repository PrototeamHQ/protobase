import { adminChange } from '../last-admin-guard'
import { effectiveRoles, globalRoles } from '../organizations/app-roles'
import type { AuthContext, StoredMember } from '../organizations/store'
import { heldWhere } from '../token-standing'
import type { DeviceApp, DeviceUser } from './current-demand'
import { deviceRecord, endDeviceAuthorizations, linkSeconds, moveDevice } from './device-records'

/** What a change of roles, or a ban, leaves someone with: as a user, or as a member of one organization. */
export type RolesLeft = { user: DeviceUser } | { member: Pick<StoredMember, 'userId' | 'organizationId' | 'appRoles'> }

/** What an admin endpoint leaves its user with, from its path and body; `undefined` when it takes nothing away. */
export const leftByAdmin = (path: string, body: Parameters<typeof adminChange>[1]): RolesLeft | undefined => {
  const change = adminChange(path, body)
  if (!change?.roles && !change?.banned) return undefined
  return { user: { id: change.userId, role: change.roles?.join(','), banned: change.banned } }
}

/**
 * Ends the authorizations of the person's devices whose role a change takes from them, and all of them on a ban. Every
 * change calls it before it is written, so failing halfway costs a new authorization and never leaves one behind, and
 * once more after, for one given in between. It goes by the roles the change leaves, not by those they hold now: another
 * change may have given the role back already, and that brings none of them back. Removing someone from an organization
 * needs none of this, as an authorization ends with its membership.
 */
export const endLostGrants = async (context: AuthContext, { organizations, pinned }: Pick<DeviceApp, 'organizations' | 'pinned'>, left: RolesLeft, providers: string[]) => {
  if (providers.length === 0) return
  if ('user' in left && left.user.banned) return endDeviceAuthorizations(context, left.user.id, providers)
  const { adapter } = context
  const userId = 'user' in left ? left.user.id : left.member.userId
  const rolesIn = async (organizationId: string | undefined) => {
    if ('user' in left) return (await heldWhere(context, left.user, organizations, organizationId, organizations ? undefined : (await pinned())?.id))?.roles
    const user = await adapter.findOne<DeviceUser>({ model: 'user', where: [{ field: 'id', value: userId }] })
    return effectiveRoles(globalRoles(user?.role), left.member.appRoles)
  }
  const accounts = await adapter.findMany<{ id: string }>({ model: 'account', where: [{ field: 'userId', value: userId }, { field: 'providerId', value: providers, operator: 'in' }] })
  for (const { id } of accounts) {
    const { generation, grant } = await deviceRecord(context, id)
    if (!grant || ('member' in left && grant.organizationId !== left.member.organizationId)) continue
    if (!(await rolesIn(grant.organizationId))?.includes(grant.role)) await moveDevice(context, id, generation, linkSeconds)
  }
}

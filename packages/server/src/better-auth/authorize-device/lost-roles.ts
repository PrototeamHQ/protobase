import type { AuthContext } from '../organizations/store'
import { heldWhere } from '../token-standing'
import type { DeviceApp, DeviceUser } from './current-demand'
import { deviceRecord, linkSeconds, moveDevice } from './device-records'

/** The requests that can take a member's app roles away; each answers the member it changed. */
export const roleLosingPaths = ['/organization/set-app-roles', '/organization/remove-member', '/organization/leave']

/** The member a finished request of `roleLosingPaths` changed, as its answer names them; nobody when it failed. */
export const changedMember = (returned: unknown) => {
  if (returned instanceof Error || typeof returned !== 'object' || returned === null) return undefined
  const { member, userId } = returned as { member?: { userId?: string } | null; userId?: string }
  return member?.userId ?? userId
}

/**
 * Ends the authorizations of the person's devices whose role they hold no more where the device works. It runs as the
 * role goes, not at the device's next request, so getting the role back brings none of them back.
 */
export const endLostGrants = async (context: AuthContext, { organizations, pinned }: Pick<DeviceApp, 'organizations' | 'pinned'>, userId: string, providers: string[]) => {
  if (providers.length === 0) return
  const { adapter } = context
  const accounts = await adapter.findMany<{ id: string }>({ model: 'account', where: [{ field: 'userId', value: userId }, { field: 'providerId', value: providers, operator: 'in' }] })
  for (const { id } of accounts) {
    const { generation, grant } = await deviceRecord(context, id)
    if (!grant) continue
    const user = await adapter.findOne<DeviceUser>({ model: 'user', where: [{ field: 'id', value: userId }] })
    const held = user && (await heldWhere(context, user, organizations, grant.organizationId, organizations ? undefined : (await pinned())?.id))
    if (!held?.roles.includes(grant.role)) await moveDevice(context, id, generation, linkSeconds)
  }
}

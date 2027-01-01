import type { Membership } from '../../types'
import { resolveActiveRole } from '../roles/active-role'
import { effectiveRoles, globalRoles } from './app-roles'
import { membershipsOf, type AuthContext } from './store'

type StoredUser = { id: string; role?: string | null }

const findUser = ({ adapter }: AuthContext, userId: string) => adapter.findOne<StoredUser>({ model: 'user', where: [{ field: 'id', value: userId }] })

/** Which of the roles a session acts with (`active`) the person holds globally now, read from the store, rather than as a member. */
export const sessionGlobalRoles = async (context: AuthContext, userId: string, active: readonly string[]): Promise<string[]> => {
  const held = globalRoles((await findUser(context, userId))?.role)
  return active.filter((role) => held.includes(role))
}

/**
 * The organizations someone is a member of, read from the store, each with the role they would act with there after a
 * switch: the session's active role (`active`) when they hold it there, globally or as the member, else their first
 * role there, else none. Organizations they only enter with a global role are not memberships, so they are left out.
 */
export const sessionMemberships = async (context: AuthContext, userId: string, active: readonly string[]): Promise<Membership[]> => {
  const user = await findUser(context, userId)
  if (!user) return []
  const global = globalRoles(user.role)
  return (await membershipsOf(context.adapter, userId)).map((member) => {
    const role = resolveActiveRole(effectiveRoles(global, member.appRoles), active)
    return { tenant: member.organizationId, roles: role === undefined ? [] : [role] }
  })
}

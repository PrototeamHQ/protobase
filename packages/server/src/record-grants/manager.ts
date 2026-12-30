import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { effectiveRoles, globalRoles, parseAppRoles } from '../better-auth/organizations/app-roles'
import { managesMembers } from '../better-auth/organizations/store'
import type { Deps } from '../deps'
import { forbidden } from '../problem'
import type { Session } from '../types'

export const denied = () => forbidden('grant-forbidden', 'Only a member manager with this right may give or take it away')

// Re-read and lock the manager's current roles. Even a token issued before a demotion cannot pass a lost role on.
export const manager = async (trx: Db, deps: Deps, session: Session) => {
  if (!session.organization || session.anonymous || session.client || session.signIn?.staff) throw denied()
  const organization = session.organization.id
  const user = deps.grantNames!.table('user')
  const member = deps.grantNames!.table('member')
  const m = member.columns
  const { rows: [actor] } = await sql<{ id: string | null; role: string | null; app: unknown; global: string }>`
    select m.id, m.${m.role} as role, m.${m.app_roles} as app, u.${user.columns.role} as global
    from ${user} u left join lateral (
      select * from ${member} where ${m.user_id} = u.id and ${m.organization_id} = ${organization} for share
    ) m on true where u.id = ${session.user.id} for share of u`.execute(trx)
  if (!actor) throw denied()
  const global = globalRoles(actor.global)
  if (!managesMembers(global, actor.role === null ? undefined : { role: actor.role })) throw denied()
  const held = effectiveRoles(global, parseAppRoles(actor.app))
  const roles = session.user.roles.filter((role) => held.includes(role))
  return { organization, member, actor: actor.id, user: { ...session.user, roles } }
}

export type Manager = Awaited<ReturnType<typeof manager>>

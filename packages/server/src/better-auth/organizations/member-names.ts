import { sql } from 'kysely'
import type { AdminAuth } from '../create-auth'
import { acrossOrganizations } from '../../organization-scope/sign-in-organization'
import { storeSqlOf } from '../store/store-sql'
import type { AuthContext } from './store'
import type { TenantValue } from '../../types'

/**
 * The names of these user ids among the members of `organization`, by user id, in one read: one who is no member there
 * or has no name is left out, as the organization's people leave them out.
 */
export const betterAuthMemberNames = (auth: AdminAuth) => async (organization: TenantValue, ids: readonly string[]): Promise<Record<string, string>> => {
  const store = storeSqlOf((await auth.$context) as unknown as AuthContext)
  const users = store.table('user')
  const m = store.table('member').columns
  const { rows } = await acrossOrganizations("users are read with their membership of the caller's organization, which the SQL names itself", () => sql<{ id: string; name: string | null }>`select u.id, u.${users.columns.name} as name
    from ${users} u where u.id in (${sql.join([...ids])}) and exists (select from ${store.table('member')} m where m.${m.user_id} = u.id and m.${m.organization_id} = ${String(organization)})`.execute(store.db))
  return Object.fromEntries(rows.flatMap((row) => (row.name ? [[String(row.id), row.name]] : [])))
}

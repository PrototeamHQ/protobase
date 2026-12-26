import { sql } from 'kysely'
import type { AdminAuth } from '../create-auth'
import type { AuthContext } from '../organizations/store'
import { storeSqlOf, type StoreSql } from '../store/store-sql'

export const currentRevision = (store: StoreSql, userId: string) => {
  const revision = store.table('token_revision')
  return sql`(select ${revision.columns.security} from ${revision} where id = ${userId})`
}

/**
 * Record this with the grant when the person connects. A restored address or lifted ban must never restore a
 * connection, even if its provider session survived. Signing compares this original value on every request.
 */
export const mcpDeviceRevision = async (auth: AdminAuth, userId: string) => {
  if (auth.users.keyTable) throw new Error('MCP devices need a managed user table for account revocation')
  const store = storeSqlOf(await auth.$context as unknown as AuthContext)
  const revision = store.table('token_revision')
  const { rev, security } = revision.columns
  const { rows } = await sql<{ security: string | null }>`select ${currentRevision(store, userId)} as security`.execute(store.db)
  if (rows[0]?.security) return rows[0].security
  // Only a person connecting a device needs a generation. Concurrent connections share the first one.
  const created = await sql<{ security: string }>`insert into ${revision} (id, ${rev}, ${security})
    values (${userId}, 0, pg_catalog.gen_random_uuid())
    on conflict (id) do update set ${security} = coalesce(${revision}.${security}, excluded.${security})
    returning ${security} as security`.execute(store.db)
  return created.rows[0]!.security
}

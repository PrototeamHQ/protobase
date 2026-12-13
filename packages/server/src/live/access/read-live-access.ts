import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { liveAccessTable } from './live-access-sql'

/**
 * The live tokens' access id the database holds, read once as the server starts; undefined while it has none, as
 * before a release's `migrate` wrote it, and then the server gives no live token, which nothing could end.
 */
export const readLiveAccess = async (db: Db) => {
  const { rows: [table] } = await sql<{ found: boolean }>`select to_regclass(${liveAccessTable}) is not null as found`.execute(db)
  if (!table!.found) return
  const { rows: [row] } = await sql<{ id: string }>`select id from ${sql.raw(liveAccessTable)}`.execute(db)
  return row?.id
}

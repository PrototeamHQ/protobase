import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { liveAccessTable } from './live-access-sql'

/**
 * The live tokens' access id the database holds, read once as the server starts, when it was recorded for `config`,
 * the SHA-256 of the config module the server runs, or for no known config (`''`), as by `protobase migrate` or a
 * bundle built without one; for any when `config` is undefined, as in development. Undefined while the database has
 * none, as before a release's `migrate` wrote it, and for an id recorded for another config, as when a server of the
 * version before starts again after the new one's `migrate` revoked its id: then the server gives no live token, which
 * nothing could end.
 */
export const readLiveAccess = async (db: Db, config?: string) => {
  const { rows: [table] } = await sql<{ found: boolean }>`select to_regclass(${liveAccessTable}) is not null as found`.execute(db)
  if (!table!.found) return
  const { rows: [row] } = await sql<{ id: string; config: string }>`select id, config from ${sql.raw(liveAccessTable)}`.execute(db)
  if (!row || (config !== undefined && row.config !== '' && row.config !== config)) return
  return row.id
}

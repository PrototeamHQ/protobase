import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'
import { broadcastChangesFunctionSql, broadcastPrefix, broadcastsSchemaSql, sendFunctionSql } from './broadcasts-schema-sql'

/**
 * The broadcasts as the database has them: step 1 once the `realtime` schema is there, `send` once `realtime.send()`
 * emits the broadcast message, and `broadcast_changes` once `realtime.broadcast_changes()` runs with an empty search
 * path, as Protobase writes it, so the row-inserting ones an import made count as missing.
 */
const readBroadcasts = async (db: Db): Promise<ModuleModel | undefined> => {
  const send = 'realtime.send(jsonb, text, text, boolean)'
  const changes = 'realtime.broadcast_changes(text, text, text, text, text, record, record, text)'
  const { rows } = await sql<{ schema: boolean; send: boolean; changes: boolean }>`select to_regnamespace('realtime') is not null as schema,
    coalesce(position(${broadcastPrefix} in pg_get_functiondef(to_regprocedure(${send}))) > 0, false) as send,
    coalesce((select proconfig @> array['search_path=""'] from pg_proc where oid = to_regprocedure(${changes})), false) as changes`.execute(db)
  const found = rows[0]!
  if (!found.schema) return
  return { lastStep: 1, replaceables: { ...(found.send && { send: 1 }), ...(found.changes && { broadcast_changes: 1 }) } }
}

/**
 * Supabase's `realtime.send()` and `realtime.broadcast_changes()`, which broadcast from the database to the relay's
 * channels of supabase-js topics as transactional logical messages, for an app with the relay. Never dropped.
 */
export const realtimeBroadcastsModule: SchemaModule = {
  label: 'realtime.send() and realtime.broadcast_changes()',
  title: "The database's broadcasts to supabase-js topics on the relay",
  steps: [{ step: 1, name: 'schema', title: 'The realtime schema', additive: true, sql: () => broadcastsSchemaSql }],
  replaceables: [
    { name: 'send', title: 'realtime.send(), which emits a broadcast message', version: 1, compatibleFrom: 1, sql: () => sendFunctionSql },
    { name: 'broadcast_changes', title: "realtime.broadcast_changes(), which sends a row's change", version: 1, compatibleFrom: 1, sql: () => broadcastChangesFunctionSql },
  ],
  resourceReplaceables: [],
  read: readBroadcasts,
}

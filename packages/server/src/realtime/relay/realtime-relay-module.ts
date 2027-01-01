import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ModuleModel, SchemaModule } from '../../schema-modules/schema-module'
import { relaySchema, relaySchemaSql, relayTables } from './relay-schema-sql'

/**
 * The `realtime_relay` schema as the database has it: step 1 once every table is there.
 * Refuses an incomplete schema, which no step records.
 */
const readRealtimeRelay = async (db: Db): Promise<ModuleModel | undefined> => {
  const names = relayTables.map((table) => `${relaySchema}.${table}`)
  const { rows } = await sql<{ found: number }>`select count(*)::int as found from unnest(${names}::text[]) as name where to_regclass(name) is not null`.execute(db)
  const { found } = rows[0]!
  if (found === 0) return
  if (found < relayTables.length) {
    throw new Error(`The ${relaySchema} schema lacks tables no step of this version of Protobase records`)
  }
  return { lastStep: 1, replaceables: {} }
}

/** The `realtime_relay` schema that carries broadcasts and presence between the processes serving the app. Never dropped. */
export const realtimeRelayModule: SchemaModule = {
  label: `the ${relaySchema} schema`,
  title: 'The relay of Realtime broadcasts and presence between the processes serving the app',
  steps: [{ step: 1, name: 'relay', title: 'The frames, presences, processes and rates tables', additive: true, sql: () => relaySchemaSql }],
  replaceables: [],
  resourceReplaceables: [],
  read: readRealtimeRelay,
}

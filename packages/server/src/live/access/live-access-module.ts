import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ModuleModel, SchemaModule } from '../../schema-modules/schema-module'
import { liveAccessTable, liveAccessTableSql } from './live-access-sql'

const readLiveAccessModule = async (db: Db): Promise<ModuleModel | undefined> => {
  const { rows } = await sql<{ found: boolean }>`select to_regclass(${liveAccessTable}) is not null as found`.execute(db)
  return rows[0]!.found ? { lastStep: 1, replaceables: {} } : undefined
}

/**
 * The table of the live tokens' access id, for an app the relay serves or can be moved to: a release's `migrate`
 * writes a new id when the config code changed and revokes the old one, so tokens given under the rules before end.
 * Never dropped.
 */
export const liveAccessModule: SchemaModule = {
  label: 'the live tokens\' access id',
  title: "The live tokens' access id, which ends the tokens given under the config before",
  steps: [{ step: 1, name: 'live_access', title: 'The relay.live_access table', additive: true, sql: () => liveAccessTableSql }],
  replaceables: [],
  resourceReplaceables: [],
  read: readLiveAccessModule,
}

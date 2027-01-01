import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'
import { syncIssuesSql, syncIssuesVersion, syncLogSql } from './sync-log-sql'
import { syncTablesSql } from './sync-sql'

export const hasSync = (model: ResourceModel) => model.sync !== undefined

/** The sync schema as the database has it: step 1 once its tables are there, step 2 once its log is too, and the view at the version its comment carries. */
const readSync = async (db: Db): Promise<ModuleModel | undefined> => {
  const { rows: [state] } = await sql<{ tables: boolean; log: boolean; version: string | null }>`select to_regclass('sync.reads') is not null as tables, to_regclass('sync.log') is not null as log,
    substring(obj_description(to_regclass('sync.issues'), 'pg_class') from '^Protobase sync (\\d+)$') as version`.execute(db)
  if (!state!.tables) return
  const version = state!.version === null ? undefined : Number(state!.version)
  if (version !== undefined && version > syncIssuesVersion) throw new Error(`Protobase's view of the sync schema is at version ${version}, newer than the ${syncIssuesVersion} this version of Protobase writes: upgrade Protobase`)
  return { lastStep: state!.log ? 2 : 1, replaceables: version === undefined ? {} : { issues: version } }
}

/** The `sync` schema: where the reads of outside systems are, what went wrong with them, and the log of that. */
export const syncModule: SchemaModule = {
  label: 'the sync schema',
  title: 'Where the syncs with outside systems are',
  steps: [
    { step: 1, name: 'sync', title: 'The sync schema', additive: true, sql: () => `${syncTablesSql};` },
    { step: 2, name: 'sync-log', title: 'Why a sync stopped, and the log of the syncs', additive: true, sql: () => `${syncLogSql};` },
  ],
  replaceables: [{ name: 'issues', title: 'What waits for a person in the syncs', version: syncIssuesVersion, compatibleFrom: 1, sql: () => `${syncIssuesSql};` }],
  resourceReplaceables: [],
  read: readSync,
}

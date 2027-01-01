import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ResourceModel } from '@protobase/schema'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'
import { syncTablesSql } from './sync-sql'

export const hasSync = (model: ResourceModel) => model.sync !== undefined

const readSync = async (db: Db): Promise<ModuleModel | undefined> => {
  const { rows: [state] } = await sql<{ found: boolean }>`select to_regclass('sync.reads') is not null as found`.execute(db)
  return state!.found ? { lastStep: 1, replaceables: {} } : undefined
}

/** The `sync` schema: where the reads of outside systems are. */
export const syncModule: SchemaModule = {
  label: 'the sync schema',
  title: 'Where the syncs with outside systems are',
  steps: [{ step: 1, name: 'sync', title: 'The sync schema', additive: true, sql: () => `${syncTablesSql};` }],
  replaceables: [],
  resourceReplaceables: [],
  read: readSync,
}

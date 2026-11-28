import type { Db } from '@protobase/query'
import { hasIndexes } from '../has-indexes'
import { relationFound } from '../relation-found'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'
import { limitsSchema, limitsTableSql, takesTable } from './limits-sql'

/** The takes table as the database has it: step 1 once it is there with its index. */
const readLimits = async (db: Db): Promise<ModuleModel | undefined> => {
  if (!(await relationFound(db, takesTable))) return
  if (!(await hasIndexes(db, limitsSchema, 'takes', ['takes_expires_at']))) throw new Error(`The table ${takesTable} lacks its index "takes_expires_at", which step 1 of the limits schema makes`)
  return { lastStep: 1, replaceables: {} }
}

/**
 * The `limits` schema: the counts of the rate limits, such as those of sign-ins and public forms, which every process
 * serving the app shares. Never dropped.
 */
export const limitsModule: SchemaModule = {
  label: 'the limits schema',
  title: 'The counts of the rate limits every process serving the app shares',
  steps: [{ step: 1, name: 'takes', title: 'The takes table and its index', additive: true, sql: () => limitsTableSql() }],
  replaceables: [],
  resourceReplaceables: [],
  read: readLimits,
}

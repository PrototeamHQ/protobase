import type { Db } from '@protobase/query'
import { hasIndexes } from '../has-indexes'
import { relationFound } from '../relation-found'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'
import { limitsSchema, limitsTableSql, singleUseTable, singleUseTableSql, takesTable } from './limits-sql'

/** The limits schema as the database has it: step 1 once the takes table is there, step 2 once the single-use table is too, each with its index. */
const readLimits = async (db: Db): Promise<ModuleModel | undefined> => {
  if (!(await relationFound(db, takesTable))) return
  if (!(await hasIndexes(db, limitsSchema, 'takes', ['takes_expires_at']))) throw new Error(`The table ${takesTable} lacks its index "takes_expires_at", which step 1 of the limits schema makes`)
  if (!(await relationFound(db, singleUseTable))) return { lastStep: 1, replaceables: {} }
  if (!(await hasIndexes(db, limitsSchema, 'single_use', ['single_use_expires_at']))) throw new Error(`The table ${singleUseTable} lacks its index "single_use_expires_at", which step 2 of the limits schema makes`)
  return { lastStep: 2, replaceables: {} }
}

/**
 * The `limits` schema: the counts of the rate limits, such as those of sign-ins and public forms, and the keys that
 * work once, such as MCP approvals, TCP bridge tokens and DPoP proofs, which every process serving the app shares.
 * Never dropped.
 */
export const limitsModule: SchemaModule = {
  label: 'the limits schema',
  title: 'The rate limits and single-use keys every process serving the app shares',
  steps: [
    { step: 1, name: 'takes', title: 'The takes table and its index', additive: true, sql: () => limitsTableSql() },
    { step: 2, name: 'single_use', title: 'The single-use table and its index', additive: true, sql: () => singleUseTableSql() },
  ],
  replaceables: [],
  resourceReplaceables: [],
  read: readLimits,
}

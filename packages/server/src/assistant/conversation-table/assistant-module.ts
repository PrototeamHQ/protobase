import type { Db } from '@protobase/query'
import { hasIndexes } from '../../has-indexes'
import { relationFound } from '../../relation-found'
import type { ModuleModel, SchemaModule } from '../../schema-modules/schema-module'
import { assistantSchema, recordsTable, recordsTableSql } from './conversations-sql'

/** The assistant schema as the database has it: step 1 once the records table is there, with its primary key. */
const readAssistant = async (db: Db): Promise<ModuleModel | undefined> => {
  if (!(await relationFound(db, recordsTable))) return
  if (!(await hasIndexes(db, assistantSchema, 'conversation_records', ['conversation_records_pkey']))) throw new Error(`The table ${recordsTable} lacks its primary key "conversation_records_pkey", which step 1 of the assistant schema makes`)
  return { lastStep: 1, replaceables: {} }
}

/** The `assistant` schema: the built-in assistant's conversations, which every process serving the app shares. */
export const assistantModule: SchemaModule = {
  label: 'the assistant schema',
  title: "The built-in assistant's conversations every process serving the app shares",
  steps: [{ step: 1, name: 'conversation_records', title: 'The conversation records table', additive: true, sql: () => recordsTableSql() }],
  replaceables: [],
  resourceReplaceables: [],
  read: readAssistant,
}

import type { Db } from '@protobase/query'
import { relationFound } from '../relation-found'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'
import { consentRecordsSql, consentRecordsTable } from './consent-sql'

/** The consent records as the database has them: step 1 once the table is there. */
const readConsent = async (db: Db): Promise<ModuleModel | undefined> => ((await relationFound(db, consentRecordsTable)) ? { lastStep: 1, replaceables: {} } : undefined)

/**
 * The append-only consent records of an app that keeps its own (`auth.consentRecords`, or analytics without a consent
 * provider), in a `consent` schema of its own. Never dropped: it is the proof of what people agreed to.
 */
export const consentModule: SchemaModule = {
  label: 'the consent records',
  title: "The append-only records of people's consent choices",
  steps: [{ step: 1, name: 'records', title: 'The consent records, which refuse every change', additive: true, sql: () => consentRecordsSql() }],
  replaceables: [],
  resourceReplaceables: [],
  read: readConsent,
}

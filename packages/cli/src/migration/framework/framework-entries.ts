import { recordInsert, type RecordRow } from '../record/record-block'
import { recordStatesModel } from '../snapshot/migration-files'
import type { DirMigration } from '../record/migration-dir'
import type { FrameworkSteps } from './framework-steps'

const names = (sections: FrameworkSteps['tables']) => sections.map(({ name }) => name).join(', ')

const afterOf = ({ afterSql }: RecordRow) => (afterSql === undefined ? undefined : { file: "the framework's statements after its transaction", text: afterSql })

// A migration of the framework's own: its statements, then the rows that record them, the first of which it finishes;
// none for tables a stopped run recorded already.
const entry = (file: string, sections: FrameworkSteps['tables'], rows: RecordRow[]): DirMigration => ({
  file,
  text: [...sections.map(({ text }) => text), ...rows.map((row) => recordInsert(row, null))].join('\n'),
  id: rows[0]?.id,
  after: rows[0] && afterOf(rows[0]),
  framework: true,
})

/**
 * The framework's steps as the migrations `migrate` applies around the app's own: `first`, the schema modules' own
 * statements, before the app's migrations, which may use what they make, with the row that records them; `last`, what
 * the modules make on the app's tables, after the migrations that make those tables, with the row that records all of
 * it. Each row goes in the transaction of what it records, so a run that stops after the first goes on from it.
 */
export const frameworkEntries = (steps: FrameworkSteps): { first: DirMigration[]; last: DirMigration[] } => {
  const rows = steps.objects.length === 0 ? [steps.record] : steps.progress ? [steps.progress] : []
  // A model that changes without a statement still gets its row, as the first entry, with nothing before it.
  const first = steps.tables.length === 0 && steps.objects.length > 0 ? [] : [entry(steps.tables.length > 0 ? `the framework's steps (${names(steps.tables)})` : "the framework's model, which needs no statement", steps.tables, rows)]
  const last = steps.objects.length === 0 ? [] : [entry(`the framework's objects on the app's tables (${names(steps.objects)})`, steps.objects, [steps.record])]
  return { first, last }
}

/**
 * Where the framework's steps go among the pending migrations: after the last one whose record states the framework's
 * model (`statesModel`), such as the auth store's steps `protobase migration` writes, or a rename of the auth store
 * written by hand, so the steps go on from the schema it made; first when there is none.
 */
export const frameworkSplit = (pending: DirMigration[]) => pending.findLastIndex(({ text }) => recordStatesModel(text)) + 1

import { recordInsert, type RecordRow } from '../record/record-block'
import { recordStatesModel } from '../snapshot/migration-files'
import type { DirMigration } from '../record/migration-dir'
import type { FrameworkSteps } from './framework-steps'

const names = (sections: FrameworkSteps['tables']) => sections.map(({ name }) => name).join(', ')

const afterOf = ({ afterSql }: RecordRow) => (afterSql === undefined ? undefined : { file: "the framework's statements after its transaction", text: afterSql })

// A migration of the framework's own: its statements, then the rows that record them, if it ends the steps, the last
// of which is the steps' own.
const entry = (file: string, sections: FrameworkSteps['tables'], rows: RecordRow[]): DirMigration => {
  const own = rows.at(-1)
  return { file, text: [...sections.map(({ text }) => text), ...rows.map((row) => recordInsert(row, null))].join('\n'), id: own?.id, after: own && afterOf(own), framework: true }
}

/**
 * The framework's steps as the migrations `migrate` applies around the app's own, all in one transaction: `first`, the
 * auth store's steps and the schema modules' own statements, before the app's migrations, which may use what they
 * make; `last`, what the modules make on the app's tables, after the migrations that make those tables. The rows that
 * record the steps go with the last of them, so a run that stops before them rolls all of them back.
 */
export const frameworkEntries = (steps: FrameworkSteps): { first: DirMigration[]; last: DirMigration[] } => {
  const recorded = [...steps.signed, steps.record]
  const rows = steps.objects.length === 0 ? recorded : []
  // A model that changes without a statement still gets its row, as the first entry, with nothing before it.
  const first = steps.tables.length === 0 && steps.objects.length > 0 ? [] : [entry(steps.tables.length > 0 ? `the framework's steps (${names(steps.tables)})` : "the framework's model, which needs no statement", steps.tables, rows)]
  const last = steps.objects.length === 0 ? [] : [entry(`the framework's objects on the app's tables (${names(steps.objects)})`, steps.objects, recorded)]
  return { first, last }
}

/**
 * Where the framework's steps go among the pending migrations: after the last one whose record states the framework's
 * model (`statesModel`), such as a file Protobase wrote before it applied its own steps, or a rename of the auth store
 * written by hand, so the steps go on from the schema it made; first when there is none.
 */
export const frameworkSplit = (pending: DirMigration[]) => pending.findLastIndex(({ text }) => recordStatesModel(text)) + 1

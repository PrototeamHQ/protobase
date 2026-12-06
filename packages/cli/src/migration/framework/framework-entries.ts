import { recordInsert } from '../record/record-block'
import { statesModel } from '../record/record-block'
import type { DirMigration } from '../record/migration-dir'
import type { FrameworkSteps } from './framework-steps'

const names = (sections: FrameworkSteps['tables']) => sections.map(({ name }) => name).join(', ')

/**
 * The framework's steps as the migrations `migrate` applies around the app's own: `first`, the auth store's steps and
 * the schema modules' own statements, before the app's migrations, which may use what they make; `last`, what the
 * modules make on the app's tables, after the migrations that make those tables, then the row that records the
 * framework's schema, with what runs once its transaction commits.
 */
export const frameworkEntries = (steps: FrameworkSteps): { first: DirMigration[]; last: DirMigration[] } => {
  const first = steps.tables.length === 0 ? [] : [{ file: `the framework's steps (${names(steps.tables)})`, text: steps.tables.map(({ text }) => text).join('\n'), id: undefined, after: undefined, framework: true }]
  const objects = steps.objects.length === 0 ? "the framework's record" : `the framework's objects on the app's tables (${names(steps.objects)})`
  const after = steps.after === undefined ? undefined : { file: "the framework's statements after its transaction", text: steps.after }
  const last = [{ file: objects, text: [...steps.objects.map(({ text }) => text), recordInsert(steps.record, null)].join('\n'), id: steps.record.id, after, framework: true }]
  return { first, last }
}

/**
 * Where the framework's steps go among the pending migrations: after the last one whose record states the framework's
 * model (`statesModel`), such as a file Protobase wrote before it applied its own steps, or a rename of the auth store
 * written by hand, so the steps go on from the schema it made; first when there is none.
 */
export const frameworkSplit = (pending: DirMigration[]) => pending.findLastIndex(({ text }) => statesModel(text)) + 1

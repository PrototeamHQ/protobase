import type { ModuleTargets } from '@protobase/server/internal'
import { organizationsNow, type AuthTarget } from './auth-target'
import { moduleSections } from './module-sections'
import { nextSnapshot } from './next-snapshot'
import { sameJson } from './same-json'
import type { Snapshot } from './snapshot-file'

/** Statements of one part, under the comment of its title. */
export type Section = { name: string; text: string }

const section = (name: string, title: string, sql: string): Section => ({ name, text: `-- ${title}.\n${sql}\n` })

export type FrameworkInput = {
  /** What the framework's schema is now: the project's snapshot, or the database's record of it. */
  before: Snapshot | undefined
  /** The config's auth store, whose organizations a first snapshot records; `undefined` with sign-in off. */
  auth: AuthTarget | undefined
  /** The schema modules the config needs (`neededModules`). */
  modules: ModuleTargets
  /** The change's id, which the snapshot ends at. */
  id: string
  protobaseVersion: string
}

/**
 * What brings the schema modules from `before` to what the config and this version of Protobase need, from the models
 * alone: `tables`, each module's own statements, which go before the app's own migrations; `objects`, what the modules
 * make on the app's tables, which go after them; `after`, what runs once their transaction commits, that of `tables`
 * (`tablesAfter`) and that of `objects` (`objectsAfter`); `breaks`, what of the statements the code before does not
 * run on, one line each; and `next`, the snapshot once it is applied, with the auth store and the decisions of
 * `before`, which the auth store's own migrations change. A model that changes without a statement has no sections.
 * `undefined` when nothing differs.
 */
export const frameworkChange = ({ before, auth, modules, id, protobaseVersion }: FrameworkInput) => {
  const written = moduleSections(before, modules)
  const tables = written.sections.flatMap(({ name, title, tables }) => (tables === undefined ? [] : [section(name, title, tables)]))
  const objects = written.sections.flatMap(({ name, title, objects }) => (objects === undefined ? [] : [section(name, title, objects)]))
  // A model that changes without a statement, such as a formula field renamed over its column, is still recorded.
  if (tables.length === 0 && objects.length === 0 && sameJson(written.model, before?.model.modules)) return
  const objectsAfter = written.sections.flatMap(({ title, after }) => (after === undefined ? [] : [section('', title, after).text.trimEnd()]))
  const joined = (parts: string[]) => (parts.length > 0 ? `${parts.join('\n\n')}\n` : undefined)
  const breaks = written.sections.flatMap(({ title, breaks }) => breaks.map((line) => `${title}: ${line}`))
  // The newest migration stating the model that the snapshot comes after, which `migration check` finds it still is.
  const after = before?.endsAt.file ? before.endsAt.id : before?.endsAt.after
  const next = nextSnapshot(before?.decisions, before?.model.auth, written.model, before ? { on: false } : organizationsNow(auth), { id, ...(after && { after }) }, protobaseVersion)
  return {
    tables,
    objects,
    ...(objectsAfter.length > 0 && { after: joined(objectsAfter)! }),
    tablesAfter: undefined,
    objectsAfter: joined(objectsAfter),
    breaks,
    next,
  }
}

export type FrameworkChange = NonNullable<ReturnType<typeof frameworkChange>>

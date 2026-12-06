import type { ModuleTargets } from '@protobase/server/internal'
import { authMigrationTitle } from '../../auth/migration-file'
import { authDifference, type OffChoices } from './auth-difference'
import { organizationsNow, type AuthTarget } from './auth-target'
import { moduleSections } from './module-sections'
import { nextSnapshot } from './next-snapshot'
import type { Snapshot } from './snapshot-file'

/** Statements of one part, under the comment of its title. */
export type Section = { name: string; text: string }

const section = (name: string, title: string, sql: string): Section => ({ name, text: `-- ${title}.\n${sql}\n` })

export type FrameworkInput = {
  /** What the framework's schema is now: the project's snapshot, or the database's record of it. */
  before: Snapshot | undefined
  /** The config's auth store; `undefined` with sign-in off. */
  auth: AuthTarget | undefined
  /** The schema modules the config needs (`neededModules`). */
  modules: ModuleTargets
  /** What becomes of the tables of the sign-in modules the config turns off. */
  off: OffChoices | undefined
  /** The change's id, which a module turned off with archive or delete records for its sign-off to name. */
  id: string
  protobaseVersion: string
}

/**
 * What brings the framework's schema from `before` to what the config and this version of Protobase need, from the
 * models alone: `tables`, the auth store's steps and each schema module's own statements, which go before the app's
 * own migrations; `objects`, what the modules make on the app's tables, which go after them; `after`, what runs once
 * their transaction commits, that of `tables` (`tablesAfter`) and that of `objects` (`objectsAfter`); `breaks`, what
 * of the schema modules' statements the code before does not run on, one line each, beside what a trial on the
 * database finds the auth store's steps take from it (`trialContractions`); the auth steps'
 * `checks`; the modules the config turns on again (`revived`); and `next`, the snapshot once it is applied.
 * `undefined` when nothing differs.
 */
export const frameworkChange = ({ before, auth, modules, off, id, protobaseVersion }: FrameworkInput) => {
  const difference = authDifference(before, auth, off, id)
  const written = moduleSections(before, modules)
  const tables = [
    ...(difference.migration ? [section('auth', authMigrationTitle, difference.migration.sql)] : []),
    ...written.sections.flatMap(({ name, title, tables }) => (tables === undefined ? [] : [section(name, title, tables)])),
  ]
  const objects = written.sections.flatMap(({ name, title, objects }) => (objects === undefined ? [] : [section(name, title, objects)]))
  if (tables.length === 0 && objects.length === 0) return
  const objectsAfter = written.sections.flatMap(({ title, after }) => (after === undefined ? [] : [section('', title, after).text.trimEnd()]))
  const tablesAfter = difference.migration?.after?.trimEnd()
  const afterParts = [...(tablesAfter ? [tablesAfter] : []), ...objectsAfter]
  const joined = (parts: string[]) => (parts.length > 0 ? `${parts.join('\n\n')}\n` : undefined)
  const breaks = written.sections.flatMap(({ title, breaks }) => breaks.map((line) => `${title}: ${line}`))
  const decisions = before && { ...before.decisions, modules: { ...before.decisions.modules, kept: difference.kept } }
  // The newest migration stating the model that the snapshot comes after, which `migration check` finds it still is.
  const after = before?.endsAt.file ? before.endsAt.id : before?.endsAt.after
  const next = nextSnapshot(decisions, difference.model, written.model, organizationsNow(auth), { id, ...(after && { after }) }, protobaseVersion)
  return {
    tables,
    objects,
    ...(afterParts.length > 0 && { after: joined(afterParts)! }),
    tablesAfter: joined(tablesAfter ? [tablesAfter] : []),
    objectsAfter: joined(objectsAfter),
    breaks,
    checks: difference.migration?.checks ?? [],
    revived: difference.changes.revived,
    next,
  }
}

export type FrameworkChange = NonNullable<ReturnType<typeof frameworkChange>>

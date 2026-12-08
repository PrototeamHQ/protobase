import type { ModuleTargets } from '@protobase/server/internal'
import { authMigrationTitle } from '../../auth/migration-file'
import { authDifference, type OffChoices } from './auth-difference'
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
 * their transaction commits; `breaks`, what of the schema modules' statements the code before does not run on, one
 * line each, beside what a trial on the database finds the auth store's steps take from it (`trialContractions`); the
 * auth steps' `checks`; the modules the config turns on again (`revived`); and `next`, the snapshot once it is
 * applied. A model that changes without a statement has no sections. `undefined` when nothing differs.
 */
export const frameworkChange = ({ before, auth, modules, off, id, protobaseVersion }: FrameworkInput) => {
  const difference = authDifference(before, auth, off, id)
  const written = moduleSections(before, modules)
  const tables = [
    ...(difference.migration ? [section('auth', authMigrationTitle, difference.migration.sql)] : []),
    ...written.sections.flatMap(({ name, title, tables }) => (tables === undefined ? [] : [section(name, title, tables)])),
  ]
  const objects = written.sections.flatMap(({ name, title, objects }) => (objects === undefined ? [] : [section(name, title, objects)]))
  // A model that changes without a statement, such as a formula field renamed over its column, is still recorded.
  if (tables.length === 0 && objects.length === 0 && sameJson(written.model, before?.model.modules)) return
  const after = [
    ...(difference.migration?.after ? [difference.migration.after.trimEnd()] : []),
    ...written.sections.flatMap(({ title, after }) => (after === undefined ? [] : [section('', title, after).text.trimEnd()])),
  ]
  const breaks = written.sections.flatMap(({ title, breaks }) => breaks.map((line) => `${title}: ${line}`))
  const decisions = before && { ...before.decisions, modules: { ...before.decisions.modules, kept: difference.kept } }
  // The newest migration stating the model that the snapshot comes after, which `migration check` finds it still is.
  const stated = before?.endsAt.file ? before.endsAt.id : before?.endsAt.after
  const next = nextSnapshot(decisions, difference.model, written.model, organizationsNow(auth), { id, ...(stated && { after: stated }) }, protobaseVersion)
  return {
    tables,
    objects,
    ...(after.length > 0 && { after: `${after.join('\n\n')}\n` }),
    breaks,
    checks: difference.migration?.checks ?? [],
    revived: difference.changes.revived,
    next,
  }
}

export type FrameworkChange = NonNullable<ReturnType<typeof frameworkChange>>

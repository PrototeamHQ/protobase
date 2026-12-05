import path from 'node:path'
import { schemaModules, targetIds, type ModuleInput, type ModuleModel, type ModuleTargets, type OffChoice, type SchemaModuleId } from '@protobase/server/internal'
import { authMigrationTitle } from '../../auth/migration-file'
import type { MigrationPart } from '../parts'
import { moduleChanges } from './module-changes'
import { defaultChosen, revivalRefused } from './module-prompts'
import { organizationsOffFacts, type OrganizationsOffFacts } from './organizations-off-facts'
import { revivedRows, type RevivedRows } from './revival-rows'
import type { AuthTarget } from './auth-target'
import { refuseInconsistent } from './consistency'
import { frameworkChange, type FrameworkChange, type Section } from './framework-change'
import { olderCodeRefusal } from '../older-code/refusal'
import type { SectionContractions } from '../older-code/trial'
import { readMigrationFiles } from './migration-files'
import { runPreconditions } from './preconditions'
import { readSnapshot, snapshotFile, writeSnapshot, type KeptModule, type Snapshot } from './snapshot-file'
import { writeAppMigration } from './write-file'

export type MigrationRun = {
  projectDir: string
  dir: string
  /** The config's auth store; `undefined` with sign-in off. */
  auth: AuthTarget | undefined
  /** The schema modules the config needs (`neededModules`), written from the snapshot like the auth store's steps. */
  modules: ModuleTargets
  /**
   * The parts of the app's own data compared with the database, its URL, what their file would take from older code
   * there (`trialContractions`), and what it has of a schema module (`SchemaModule.read`); `undefined` without
   * `DATABASE_URL`.
   */
  database:
    | { url: string; parts: MigrationPart[]; contractions: (sections: readonly Section[], dropped: readonly string[]) => Promise<SectionContractions[]>; readModule: (id: SchemaModuleId, input: ModuleInput) => Promise<ModuleModel | undefined> }
    | undefined
  protobaseVersion: string
  newId: () => string
  /** What becomes of the tables of a module the config turns off (`--off`); asked with `chooseOff` when undefined. */
  off?: OffChoice
  /** Asks what becomes of them, on a terminal; without it and without `off`, turning a module off is refused. */
  chooseOff?: (modules: readonly KeptModule[], facts?: OrganizationsOffFacts) => Promise<OffChoice>
  /** Asks whether the store's only organization, not the default one, becomes the default, as organizations turn off. */
  offerDefault?: (organization: NonNullable<OrganizationsOffFacts['only']>) => Promise<boolean>
  /** Brings back the rows a module turned on again kept (`--force`). */
  force?: boolean
  /** Asks whether to bring them back, on a terminal; without it and without `force`, they are refused. */
  confirmRevival?: (rows: RevivedRows) => Promise<boolean>
}

// Refuses a module turned on again while its kept tables hold rows, unless they are brought back.
const checkRevivals = async (url: string, run: MigrationRun, revived: readonly KeptModule[]) => {
  if (revived.length === 0 || run.force) return
  for (const rows of await revivedRows(url, run.auth!.names, revived)) {
    if (!(run.confirmRevival && (await run.confirmRevival(rows)))) throw new Error(revivalRefused(rows))
  }
}

// Refuses to bring a module from its first step onto a database that has it already, as made by an earlier version's
// migration, which the snapshot does not record until a baseline reads it.
const refuseUnrecorded = async (read: NonNullable<MigrationRun['database']>['readModule'], snapshot: Snapshot | undefined, next: Snapshot, targets: ModuleTargets) => {
  for (const name of targetIds(targets)) {
    if (snapshot?.model.modules?.[name] || !next.model.modules?.[name] || !(await read(name, targets[name]!))) continue
    throw new Error(`The database has ${schemaModules[name].label}, which ${snapshotFile} does not record: describe it with \`protobase migration baseline\`, run against the database with the project's migrations applied, then run \`protobase migration\` again`)
  }
}

// What goes dark as organizations turn off, read from the database, once the store's only organization is offered as the
// default: choosing it stops the run, for the config to name it first.
const offFacts = async (run: MigrationRun, turnedOff: readonly KeptModule[]) => {
  const defaultId = run.auth?.organizations?.default.id
  if (!run.database || defaultId === undefined || !turnedOff.some(({ module }) => module === 'organizations')) return
  const facts = await organizationsOffFacts(run.database.url, run.auth!.names, defaultId)
  if (facts.only && run.offerDefault && (await run.offerDefault(facts.only))) throw new Error(defaultChosen(facts.only))
  return facts
}

/** The line the files of the framework's schema an earlier `protobase migration` wrote open with, under their header. */
export const earlierIntro = `-- Written by \`protobase migration\` from the config and ${snapshotFile}; applied with the project's other migrations.\n`

/** The line the files `protobase migration` writes open with: the app's own part of what the config needs. */
export const intro = `-- Written by \`protobase migration\` from the config, compared with the database; applied with the project's other migrations.\n`

/** What `protobase migration` wrote: the snapshot, when the framework's schema changed, and the file of the app's part. */
export type MigrationWritten = { snapshot: string | undefined; file: string | undefined; change: FrameworkChange | undefined }

/**
 * `protobase migration`: rewrites the snapshot to the framework's schema the config and this version of Protobase
 * need, which `protobase migrate` brings the database to with the framework's own steps: the auth store's and the
 * schema modules', from the snapshot alone. With a database, the steps' checks run against its rows, and the parts of
 * the app's own data, such as the definitions of user tables its code owns now, are compared with it and written as
 * the project's next migration. Every part is compared before anything is written.
 */
export const runMigration = async (run: MigrationRun): Promise<MigrationWritten> => {
  const { projectDir, dir, auth, modules, database, protobaseVersion, newId } = run
  const snapshot = await readSnapshot(projectDir)
  const files = await readMigrationFiles(dir)
  refuseInconsistent(snapshot, files)
  if (!snapshot && auth && files.some(({ text }) => text.includes(authMigrationTitle))) {
    throw new Error(`The project has auth migrations from before ${snapshotFile}: start it with \`protobase migration baseline\`, run against the database with the project's migrations applied, then run \`protobase migration\` again`)
  }
  const { off: turnedOff } = moduleChanges(snapshot, auth)
  const off = run.off ?? (turnedOff.length > 0 && run.chooseOff ? await run.chooseOff(turnedOff, await offFacts(run, turnedOff)) : undefined)
  const change = frameworkChange({ before: snapshot, auth, modules, off, id: newId(), protobaseVersion })
  if (database && change) {
    await checkRevivals(database.url, run, change.revived)
    if (change.checks.length > 0) await runPreconditions(database.url, change.checks)
    await refuseUnrecorded(database.readModule, snapshot, change.next, modules)
  }
  const compared: Section[] = []
  for (const part of database?.parts ?? []) {
    const sql = await part.sql()
    if (sql !== undefined) compared.push({ name: part.name, text: `-- ${part.title}.\n${sql}\n` })
  }
  // What the app's part takes from older code is refused.
  const refused = database && compared.length > 0 ? await database.contractions(compared, []) : []
  if (refused.length > 0) throw new Error(olderCodeRefusal(refused))
  const file = compared.length > 0 ? await writeAppMigration(dir, compared.map(({ name }) => name).join('_'), [intro, ...compared.map(({ text }) => text)].join('\n')) : undefined
  if (change) await writeSnapshot(projectDir, change.next)
  return { snapshot: change && path.join(projectDir, snapshotFile), file, change }
}

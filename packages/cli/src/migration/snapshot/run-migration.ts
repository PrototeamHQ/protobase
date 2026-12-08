import path from 'node:path'
import { droppedTableIds, schemaModules, targetIds, type ModuleInput, type ModuleModel, type ModuleTargets, type OffChoice, type SchemaModuleId } from '@protobase/server/internal'
import { authMigrationTitle } from '../../auth/migration-file'
import type { MigrationPart } from '../parts'
import { moduleChanges } from './module-changes'
import { defaultChosen, revivalRefused } from './module-prompts'
import { organizationsOffFacts, type OrganizationsOffFacts } from './organizations-off-facts'
import { revivedRows, type RevivedRows } from './revival-rows'
import { authDifference } from './auth-difference'
import { organizationsNow, type AuthTarget } from './auth-target'
import { refuseInconsistent } from './consistency'
import { frameworkChange, type FrameworkChange, type Section } from './framework-change'
import { breaksOlderCodeNote, olderCodeRefusal } from '../older-code/refusal'
import type { SectionContractions } from '../older-code/trial'
import { readMigrationFiles } from './migration-files'
import { runPreconditions } from './preconditions'
import { nextSnapshot } from './next-snapshot'
import { readSnapshot, snapshotFile, writeSnapshot, type KeptModule, type Snapshot } from './snapshot-file'
import { writeAppMigration, writeMigrationFile } from './write-file'

export type { Section }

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

/** The line the files `protobase migration` writes open with: the app's own part of what the config needs. */
export const intro = `-- Written by \`protobase migration\` from the config, compared with the database; applied with the project's other migrations.\n`

/** The line the file of the auth store's steps opens with, under its header. */
export const authIntro = `-- Written by \`protobase migration\` from the config and ${snapshotFile}; applied with the project's other migrations.\n`

/**
 * What `protobase migration` wrote: the snapshot, when the framework's schema changed; the file of the auth store's
 * steps, which states the store's model; and the file of the app's part.
 */
export type MigrationWritten = { snapshot: string | undefined; authFile: string | undefined; file: string | undefined; change: FrameworkChange | undefined }

/**
 * `protobase migration`: writes the auth store's steps as the project's next migration, which states the store's
 * model, as before; records in the snapshot the schema modules the config and this version of Protobase need, which
 * `protobase migrate` brings the database to with the framework's own steps after that file, from the snapshot alone;
 * and, with a database, writes the parts of the app's own data compared with it, such as the definitions of user
 * tables its code owns now, as the project's next migration after them. The steps' checks run against the database's
 * rows. Every part is compared before anything is written.
 */
export const recordMigration = async (run: MigrationRun): Promise<MigrationWritten> => {
  const { projectDir, dir, auth, modules, database, protobaseVersion, newId } = run
  const snapshot = await readSnapshot(projectDir)
  const files = await readMigrationFiles(dir)
  refuseInconsistent(snapshot, files)
  if (!snapshot && auth && files.some(({ text }) => text.includes(authMigrationTitle))) {
    throw new Error(`The project has auth migrations from before ${snapshotFile}: start it with \`protobase migration baseline\`, run against the database with the project's migrations applied, then run \`protobase migration\` again`)
  }
  const { off: turnedOff } = moduleChanges(snapshot, auth)
  const off = run.off ?? (turnedOff.length > 0 && run.chooseOff ? await run.chooseOff(turnedOff, await offFacts(run, turnedOff)) : undefined)
  // The auth file's id, which a module turned off with archive or delete records, for its sign-off to name.
  const authId = newId()
  const difference = authDifference(snapshot, auth, off, authId)
  if (database) await checkRevivals(database.url, run, difference.changes.revived)
  if (database && difference.migration && difference.migration.checks.length > 0) await runPreconditions(database.url, difference.migration.checks)
  // The snapshot once the auth store's file is written, which ends at it, that the schema modules' change goes on from.
  const decisions = snapshot && { ...snapshot.decisions, modules: { ...snapshot.decisions.modules, kept: difference.kept } }
  const before = difference.migration ? nextSnapshot(decisions, difference.model, snapshot?.model.modules, organizationsNow(auth), { id: authId, file: 'auth' }, protobaseVersion) : snapshot
  const change = frameworkChange({ before, auth, modules, id: newId(), protobaseVersion })
  if (database && change) await refuseUnrecorded(database.readModule, snapshot, change.next, modules)
  const authSection = difference.migration && { name: 'auth', text: `-- ${authMigrationTitle}.\n${difference.migration.sql}\n` }
  const compared: Section[] = []
  for (const part of database?.parts ?? []) {
    const sql = await part.sql()
    if (sql !== undefined) compared.push({ name: part.name, text: `-- ${part.title}.\n${sql}\n` })
  }
  // What the auth store's steps take from older code makes its file break it; what the app's part takes is refused.
  const found = database && (authSection || compared.length > 0) ? await database.contractions([...(authSection ? [authSection] : []), ...compared], auth ? droppedTableIds(auth.names) : []) : []
  const refused = found.filter(({ name }) => name !== 'auth')
  if (refused.length > 0) throw new Error(olderCodeRefusal(refused))
  const authFile = authSection ? await writeAuthFile(run, snapshot, decisions, difference, authSection, found, authId) : undefined
  if (change) await writeSnapshot(projectDir, change.next)
  const file = compared.length > 0 ? await writeAppMigration(dir, compared.map(({ name }) => name).join('_'), [intro, ...compared.map(({ text }) => text)].join('\n')) : undefined
  return { snapshot: (authFile || change) && path.join(projectDir, snapshotFile), authFile, file, change }
}

/** `protobase migration`, as `recordMigration`: the migration it wrote, the auth store's or else the app's, if any. */
export const runMigration = async (run: MigrationRun) => {
  const written = await recordMigration(run)
  return written.authFile ?? written.file
}

// The auth store's steps as the project's next migration, with what runs once it commits, and the snapshot ending at it
// with the store's model and what the change decided of the modules it keeps.
const writeAuthFile = async (run: MigrationRun, snapshot: Snapshot | undefined, decisions: Snapshot['decisions'] | undefined, difference: ReturnType<typeof authDifference>, section: Section, found: readonly SectionContractions[], id: string) => {
  const breaking = found.flatMap(({ found: lines }) => lines.map((line) => `The sign-in modules' steps: ${line}`))
  const after = difference.migration!.after?.trimEnd()
  const content = {
    name: 'auth',
    inheritsModules: true,
    body: [authIntro, ...(breaking.length > 0 ? [breaksOlderCodeNote(breaking)] : []), section.text].join('\n'),
    additive: breaking.length === 0,
    ...(breaking.length > 0 && { kind: { custom: false, additive: false, breaksOlderCode: true } }),
    ...(after && { after: `${after}\n` }),
  }
  const draft = { previous: snapshot, auth: difference.model, modules: snapshot?.model.modules, organizations: organizationsNow(run.auth), protobaseVersion: run.protobaseVersion, ...(decisions && { decisions }) }
  return writeMigrationFile(run.projectDir, run.dir, content, draft, id)
}

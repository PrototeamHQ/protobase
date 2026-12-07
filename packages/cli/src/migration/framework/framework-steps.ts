import type { ISql } from 'postgres'
import { droppedTableIds, recordTable, type ModuleTargets } from '@protobase/server/internal'
import type { RecordRow } from '../record/record-block'
import type { AuthTarget } from '../snapshot/auth-target'
import type { SectionContractions } from '../older-code/trial'
import { frameworkChange, type FrameworkChange, type Section } from '../snapshot/framework-change'
import { sameJson } from '../snapshot/same-json'
import { frameworkRow, tablesModel } from './record-rows'
import { heldModel, neededModel, replayedModules, retiredModules } from './replay-inputs'
import { snapshotFile, snapshotFormat, type Snapshot } from '../snapshot/snapshot-file'

/**
 * What `migrate` brings the framework's schema to: the project's snapshot, and the config's auth store and schema
 * modules; with `contractions`, what the steps would take from older code on the database (`trialContractions`), which
 * keeps the row that records them from being additive.
 */
export type FrameworkTarget = {
  snapshot: Snapshot | undefined
  auth: AuthTarget | undefined
  modules: ModuleTargets
  contractions?: (sections: readonly Section[], dropped: readonly string[]) => Promise<SectionContractions[]>
}

// A row of the record as JSON, so a record made before its `decisions` column reads as one without them.
type RecordJson = { id: string; protobase_version: string; model: Snapshot['model']; model_hash: string; physical: Snapshot['physical']; decisions?: Snapshot['decisions'] | null }

/**
 * The framework's schema the database's record holds, as a snapshot: its newest row, with what it decided, or, for a
 * row that records none, the project's snapshot's decisions; `undefined` without a row.
 */
export const recordedSnapshot = async (tx: ISql, committed: Snapshot | undefined): Promise<Snapshot | undefined> => {
  const [found] = await tx<{ found: boolean }[]>`select to_regclass(${recordTable}) is not null as found`
  if (!found!.found) return
  const [newest] = await tx.unsafe<{ row: RecordJson }[]>(`select to_jsonb(h) as row from ${recordTable} h order by applied_at desc limit 1`)
  if (!newest) return
  const { row } = newest
  const decisions = row.decisions ?? committed?.decisions ?? { modules: { kept: [], archived: [] }, organizations: { everOn: false, defaultOrganization: null } }
  return { format: snapshotFormat, protobaseVersion: row.protobase_version, endsAt: { id: row.id }, modelHash: row.model_hash, model: row.model, decisions, physical: row.physical }
}

/** What `migrate` says when the project has no snapshot to apply the framework's steps from. */
export const noSnapshot = `${snapshotFile} is missing, so none of the framework's steps were applied: run \`protobase migration\`, then migrate again`

/** Why `migrate` does not apply the framework's steps when the snapshot does not record what the config needs. */
export const snapshotBehind = `${snapshotFile} does not record the framework's schema the config and this version of Protobase need: run \`protobase migration\`, commit ${snapshotFile}, and migrate again`

/**
 * The framework's steps `migrate` applies, and the rows that record them: `record` once all of them are applied, and
 * `progress` once the tables are, when objects on the app's tables follow them and a stopped run did not record it.
 */
export type FrameworkSteps = FrameworkChange & { record: RecordRow; progress: RecordRow | undefined }

/**
 * The first of `named`, `named#2`, `named#3` and so on that the record has no row of, and whether its tables are
 * applied already (`tablesDone`): a database that has a row of the snapshot already, as one it comes back to, or one
 * whose config needs more of what it records than before, records its steps again under a name of their own. A run that
 * stopped once the tables were applied left only the name's progress row, so its retry, which finds the database with
 * that row's model (`current`), goes on under the same name; a progress row the database moved on from, as another
 * snapshot was applied over it, takes the name, so a later run applies the tables again and records them under the next.
 */
const freeRecordId = async (tx: ISql, named: string, current: string) => {
  const rows = await tx.unsafe<{ id: string; model_hash: string }[]>(`select id, model_hash from ${recordTable} where starts_with(id, $1)`, [named])
  const progressOf = (id: string) => rows.find((row) => row.id === `${id}:tables`)
  const taken = (id: string) => rows.some((row) => row.id === id) || (progressOf(id) !== undefined && progressOf(id)!.model_hash !== current)
  let count = 1
  while (taken(count === 1 ? named : `${named}#${count}`)) count++
  const id = count === 1 ? named : `${named}#${count}`
  return { id, tablesDone: progressOf(id) !== undefined }
}

/**
 * Refuses a snapshot that does not record what the config and this version of Protobase need of the schema modules,
 * from the snapshot alone, so `migrate` refuses it before it applies any file.
 */
export const refuseSnapshotBehind = (target: FrameworkTarget, protobaseVersion: string) => {
  const committed = target.snapshot
  if (!committed) return
  if (frameworkChange({ before: committed, auth: target.auth, modules: target.modules, id: committed.endsAt.id, protobaseVersion })) throw new Error(snapshotBehind)
}

/**
 * The framework's steps that bring the database from what its record holds (`recordedSnapshot`) to the project's
 * snapshot, read in `tx`: the same steps `protobase migration` compared, from the models alone, with the modules it
 * keeps that the database lacks. Refuses a snapshot that does not record what the config and this version of Protobase
 * need, whatever the database has, and steps that would bring the database anywhere else than the snapshot in what the
 * config needs; the objects the snapshot keeps for older code are recorded as the database has them. `undefined` when
 * the database has the snapshot's schema already; `unrecorded` when the config needs some of it and the project has no
 * snapshot yet, as between the two runs of an import, which leaves the steps for later. `between` are the app's pending
 * files that apply after the tables and before the objects, which the trial of what the steps take runs with them.
 */
export const frameworkSteps = async (tx: ISql, target: FrameworkTarget, protobaseVersion: string, between: readonly Section[] = []): Promise<FrameworkSteps | 'unrecorded' | undefined> => {
  refuseSnapshotBehind(target, protobaseVersion)
  const committed = target.snapshot
  const before = await recordedSnapshot(tx, committed)
  const modules = replayedModules(target.modules, committed, before)
  const change = frameworkChange({ before, auth: target.auth, modules, id: committed?.endsAt.id ?? '', protobaseVersion: committed?.protobaseVersion ?? protobaseVersion })
  if (!committed) return change ? 'unrecorded' : undefined
  if (!change) return
  // Neither the snapshot's modules nor the database's that the config does not need are held to anything.
  const retired = [...new Set([...retiredModules(committed, target.modules), ...retiredModules(change.next, target.modules)])]
  const needed = (model: Snapshot['model']) => neededModel(heldModel(model, retired), target.modules)
  if (!sameJson(needed(change.next.model), needed(committed.model))) throw new Error(snapshotBehind)
  // Tried as they apply, the app's files `between` the tables and the objects included, so what the objects make again,
  // such as a changed formula's column, is not taken; only what the steps take counts.
  const own = new Set([...change.tables, ...change.objects].map(({ name }) => name))
  const tried = target.contractions ? await target.contractions([...change.tables, ...between, ...change.objects], target.auth ? droppedTableIds(target.auth.names) : []) : []
  const taken = tried.filter(({ name }) => own.has(name))
  const breaks = [...change.breaks, ...taken.flatMap(({ name, found }) => found.map((line) => `${name}: ${line}`))]
  const additive = breaks.length === 0
  const split = change.tables.length > 0 && change.objects.length > 0
  // The record holds what the steps make: what the config needs as the snapshot has it, and the objects kept for older
  // code as the database has them, which a fresh one never had.
  const model = change.next.model
  const decisions = before?.decisions ?? committed.decisions
  // A snapshot that ends at a file, such as an auth migration, has the file's own row: the steps' row is named after it.
  const named = committed.endsAt.file ? `${committed.endsAt.id}:modules` : committed.endsAt.id
  const free = before === undefined ? { id: named, tablesDone: false } : await freeRecordId(tx, named, before.modelHash)
  const record = frameworkRow(free.id, committed, model, decisions, additive, split ? change.objectsAfter : 'after' in change ? change.after : undefined)
  // A run that stopped after the tables recorded them already; what its retry writes of them again is safe to repeat,
  // such as dropping a moved rollup's function, and is not recorded twice.
  const progress = split && !free.tablesDone ? frameworkRow(`${free.id}:tables`, committed, tablesModel(before, change.next), decisions, additive, change.tablesAfter) : undefined
  return { ...change, breaks, record, progress }
}

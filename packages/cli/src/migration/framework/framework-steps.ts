import type { ISql } from 'postgres'
import { droppedTableIds, recordTable, type ModuleTargets } from '@protobase/server/internal'
import type { RecordRow } from '../record/record-block'
import type { AuthTarget } from '../snapshot/auth-target'
import type { SectionContractions } from '../older-code/trial'
import { frameworkChange, type FrameworkChange, type Section } from '../snapshot/framework-change'
import { moduleChanges } from '../snapshot/module-changes'
import { sameJson } from '../snapshot/same-json'
import { frameworkRow, tablesModel } from './record-rows'
import { heldModel, recordedModel, recordedOff, replayedModules, retiredModules, rowDecisions, sameDecisions } from './replay-inputs'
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
 * row that records none, as a row of a file Protobase wrote before it applied its own steps, the project's snapshot's
 * decisions as that row's model allows them (`rowDecisions`); `undefined` without a row.
 */
export const recordedSnapshot = async (tx: ISql, committed: Snapshot | undefined): Promise<Snapshot | undefined> => {
  const [found] = await tx<{ found: boolean }[]>`select to_regclass(${recordTable}) is not null as found`
  if (!found!.found) return
  const [newest] = await tx.unsafe<{ row: RecordJson }[]>(`select to_jsonb(h) as row from ${recordTable} h order by applied_at desc limit 1`)
  if (!newest) return
  const { row } = newest
  const decisions = row.decisions ?? rowDecisions(row.model, committed)
  return { format: snapshotFormat, protobaseVersion: row.protobase_version, endsAt: { id: row.id }, modelHash: row.model_hash, model: row.model, decisions, physical: row.physical }
}

/** What `migrate` says when the project has no snapshot to apply the framework's steps from. */
export const noSnapshot = `${snapshotFile} is missing, so none of the framework's steps were applied: run \`protobase migration\`, then migrate again`

/** Why `migrate` does not apply the framework's steps when the snapshot does not record what the config needs. */
export const snapshotBehind = `${snapshotFile} does not record the framework's schema the config and this version of Protobase need: run \`protobase migration\`, commit ${snapshotFile}, and migrate again`

/**
 * The framework's steps `migrate` applies, and the rows that record them: `record` once all of them are applied;
 * `progress` once the tables are, when objects on the app's tables follow them; and a row of each earlier change the
 * snapshot names as the one that turned a module off with archive or delete, for its sign-off to find (`signed`).
 */
export type FrameworkSteps = FrameworkChange & { record: RecordRow; progress: RecordRow | undefined; signed: RecordRow[] }

/**
 * Refuses a snapshot that does not record what the config and this version of Protobase need, from the snapshot alone,
 * so `migrate` refuses it before it applies any file.
 */
export const refuseSnapshotBehind = (target: FrameworkTarget, protobaseVersion: string) => {
  const committed = target.snapshot
  if (committed && frameworkChange({ before: committed, auth: target.auth, modules: target.modules, off: undefined, id: committed.endsAt.id, protobaseVersion })) throw new Error(snapshotBehind)
}

/**
 * The framework's steps that bring the database from what its record holds (`recordedSnapshot`) to the project's
 * snapshot, read in `tx`: the same steps `protobase migration` compared, from the models alone, with each module's off
 * choice as the snapshot recorded it, and the modules it keeps that the database lacks. Refuses a snapshot that does
 * not record what the config and this version of Protobase need, whatever the database has, and steps that would bring
 * the database anywhere else. `undefined` when the database has the snapshot's schema already; `unrecorded` when the
 * config needs some of it and the project has no snapshot yet, as between the two runs of an import, which leaves the
 * steps for later.
 */
export const frameworkSteps = async (tx: ISql, target: FrameworkTarget, protobaseVersion: string): Promise<FrameworkSteps | 'unrecorded' | undefined> => {
  refuseSnapshotBehind(target, protobaseVersion)
  const committed = target.snapshot
  const before = await recordedSnapshot(tx, committed)
  // Without a snapshot no module turned off has a choice recorded for its tables, so the steps wait for one.
  if (!committed && moduleChanges(before, target.auth).off.length > 0) return 'unrecorded'
  const off = recordedOff(committed, before, target.auth)
  const modules = replayedModules(target.modules, committed, before)
  const change = frameworkChange({ before, auth: target.auth, modules, off, id: committed?.endsAt.id ?? '', protobaseVersion: committed?.protobaseVersion ?? protobaseVersion })
  if (!change) return
  if (!committed) return 'unrecorded'
  // A fresh database has no history of organizations: it takes the snapshot's, which no step changes.
  const next = before ? change.next : { ...change.next, decisions: { ...change.next.decisions, organizations: committed.decisions.organizations } }
  const switched = moduleChanges(before, target.auth)
  const switchedModules = [...switched.off, ...switched.revived].map(({ module }) => module)
  const retired = retiredModules(committed, target.modules)
  if (!sameJson(heldModel(next.model, retired), heldModel(committed.model, retired)) || !sameDecisions(next.decisions, committed.decisions, before, switchedModules)) throw new Error(snapshotBehind)
  // The modules the config no longer needs stay as the database has them, or as a fresh one makes them.
  const model = retired.length > 0 ? recordedModel(committed.model, next.model, retired) : committed.model
  const taken = target.contractions ? await target.contractions(change.tables, target.auth ? droppedTableIds(target.auth.names) : []) : []
  const breaks = [...change.breaks, ...taken.flatMap(({ name, found }) => found.map((line) => `${name}: ${line}`))]
  const additive = breaks.length === 0
  const split = change.tables.length > 0 && change.objects.length > 0
  const tables = split ? tablesModel(before, next) : model
  const record = frameworkRow(committed.endsAt.id, committed, model, next.decisions, additive, split ? change.objectsAfter : change.after)
  const progress = split ? frameworkRow(`${committed.endsAt.id}:tables`, committed, tables, next.decisions, additive, change.tablesAfter) : undefined
  // The earlier changes that turned a module off with archive or delete, which this one applies, recorded as applied with it.
  const earlier = [...new Set(next.decisions.modules.kept.flatMap(({ module, off: kept }) => (kept && switched.off.some((entry) => entry.module === module) && kept.file !== committed.endsAt.id ? [kept.file] : [])))]
  const signed = earlier.map((id) => frameworkRow(id, committed, tables, next.decisions, additive, undefined))
  return { ...change, breaks, record, progress, signed }
}

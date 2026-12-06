import type { ISql } from 'postgres'
import { droppedTableIds, recordTable, type ModuleTargets, type OffChoice } from '@protobase/server/internal'
import type { RecordRow } from '../record/record-block'
import type { AuthTarget } from '../snapshot/auth-target'
import type { SectionContractions } from '../older-code/trial'
import { frameworkChange, type FrameworkChange, type Section } from '../snapshot/framework-change'
import { moduleChanges } from '../snapshot/module-changes'
import { sameJson } from '../snapshot/same-json'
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
 * The framework's schema the database's record holds, as a snapshot: its newest row, with what the project's snapshot
 * decided when the row records no decisions, as a row of a file Protobase wrote before it applied its own steps;
 * `undefined` without a row.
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

// What the snapshot chose for the tables of the sign-in modules the config turns off since `before`: archive or delete
// as their kept entry records it, otherwise keep; `undefined` when the snapshot keeps none of them.
const chosenOff = (committed: Snapshot | undefined, before: Snapshot | undefined, auth: AuthTarget | undefined): OffChoice | undefined => {
  const [first] = moduleChanges(before, auth).off
  const kept = first && committed?.decisions.modules.kept.find(({ module }) => module === first.module)
  if (!kept) return
  return kept.off?.choice ?? 'keep'
}

/** What `migrate` says when the project has no snapshot to apply the framework's steps from. */
export const noSnapshot = `${snapshotFile} is missing, so none of the framework's steps were applied: run \`protobase migration\`, then migrate again`

/** Why `migrate` does not apply the framework's steps when the snapshot does not record what the config needs. */
export const snapshotBehind = `${snapshotFile} does not record the framework's schema the config and this version of Protobase need: run \`protobase migration\`, commit ${snapshotFile}, and migrate again`

/** The framework's steps `migrate` applies, and the row that records them, once they are applied, in the record. */
export type FrameworkSteps = FrameworkChange & { record: RecordRow }

/**
 * The framework's steps that bring the database from what its record holds (`recordedSnapshot`) to the project's
 * snapshot, read in `tx`: the same steps `protobase migration` compared, from the models alone. Refuses when they
 * would bring it anywhere else, such as when the config or the version of Protobase changed since the snapshot was
 * written. `undefined` when the database has the snapshot's schema already; `unrecorded` when the config needs some of
 * it and the project has no snapshot yet, as between the two runs of an import, which leaves the steps for later.
 */
export const frameworkSteps = async (tx: ISql, target: FrameworkTarget, protobaseVersion: string): Promise<FrameworkSteps | 'unrecorded' | undefined> => {
  const committed = target.snapshot
  const before = await recordedSnapshot(tx, committed)
  const off = chosenOff(committed, before, target.auth)
  const change = frameworkChange({ before, auth: target.auth, modules: target.modules, off, id: committed?.endsAt.id ?? '', protobaseVersion: committed?.protobaseVersion ?? protobaseVersion })
  if (!change) return
  const { next } = change
  if (!committed) return 'unrecorded'
  if (!sameJson(next.model, committed.model) || !sameJson(next.decisions, committed.decisions)) throw new Error(snapshotBehind)
  const taken = target.contractions ? await target.contractions(change.tables, target.auth ? droppedTableIds(target.auth.names) : []) : []
  const breaks = [...change.breaks, ...taken.flatMap(({ name, found }) => found.map((line) => `${name}: ${line}`))]
  // The snapshot's own model, which the server's startup compares as written.
  const record: RecordRow = {
    id: committed.endsAt.id,
    number: null,
    name: `protobase ${committed.protobaseVersion}`,
    protobaseVersion: committed.protobaseVersion,
    model: { model: committed.model, modelHash: committed.modelHash, physical: committed.physical },
    decisions: committed.decisions,
    additive: breaks.length === 0,
    completed: change.after === undefined,
    ...(change.after !== undefined && { afterSql: change.after }),
  }
  return { ...change, breaks, record }
}

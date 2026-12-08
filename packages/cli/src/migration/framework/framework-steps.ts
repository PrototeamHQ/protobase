import type { ISql } from 'postgres'
import { droppedTableIds, recordTable, type KeptModule, type ModuleTargets } from '@protobase/server/internal'
import type { RecordRow } from '../record/record-block'
import type { AuthTarget } from '../snapshot/auth-target'
import type { SectionContractions } from '../older-code/trial'
import { frameworkChange, type FrameworkChange, type Section } from '../snapshot/framework-change'
import { moduleChanges } from '../snapshot/module-changes'
import { sameJson } from '../snapshot/same-json'
import { frameworkRow } from './record-rows'
import { heldModel, neededModel, reconciledKept, recordedOff, replayedModules, retiredModules, rowDecisions, sameDecisions } from './replay-inputs'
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
 * Which of the modules `committed` keeps the database has the tables of, each in the store's schema, or found by the
 * search path without one.
 */
const keptTablesPresent = async (tx: ISql, committed: Snapshot | undefined) => {
  const schema = committed?.model.auth?.schema ?? null
  const kept = committed?.decisions.modules.kept ?? []
  const names = [...new Set(kept.flatMap(({ tables }) => Object.values(tables).map(({ name }) => name)))]
  const found = names.length === 0 ? [] : await tx<{ name: string }[]>`select name from unnest(${names}::text[]) as name where to_regclass(case when ${schema}::text is null then quote_ident(name) else quote_ident(${schema}::text) || '.' || quote_ident(name) end) is not null`
  const present = new Set(found.map(({ name }) => name))
  return (module: KeptModule) => Object.values(module.tables).every(({ name }) => present.has(name))
}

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
  const decisions = row.decisions ?? rowDecisions(row.model, committed, await keptTablesPresent(tx, committed))
  return { format: snapshotFormat, protobaseVersion: row.protobase_version, endsAt: { id: row.id }, modelHash: row.model_hash, model: row.model, decisions, physical: row.physical }
}

/** What `migrate` says when the project has no snapshot to apply the framework's steps from. */
export const noSnapshot = `${snapshotFile} is missing, so none of the framework's steps were applied: run \`protobase migration\`, then migrate again`

/** Why `migrate` does not apply the framework's steps when the snapshot does not record what the config needs. */
export const snapshotBehind = `${snapshotFile} does not record the framework's schema the config and this version of Protobase need: run \`protobase migration\`, commit ${snapshotFile}, and migrate again`

/**
 * The framework's steps `migrate` applies, in one transaction with the app's files between them, and the rows that
 * record them: `record`, and a row of each earlier change the snapshot names as the one that turned a module off with
 * archive or delete, which the record lacks, for its sign-off to find (`signed`).
 */
export type FrameworkSteps = FrameworkChange & { record: RecordRow; signed: RecordRow[] }

/**
 * The first of `named`, `named#2`, `named#3` and so on that the record has no row of: a database that has a row of the
 * snapshot already, as one it comes back to, or one whose config needs more of what it records than before, records its
 * steps again under a name of their own.
 */
const freeRecordId = async (tx: ISql, named: string) => {
  const rows = await tx.unsafe<{ id: string }[]>(`select id from ${recordTable} where starts_with(id, $1)`, [named])
  const taken = (id: string) => rows.some((row) => row.id === id)
  let count = 1
  while (taken(count === 1 ? named : `${named}#${count}`)) count++
  return count === 1 ? named : `${named}#${count}`
}

// The config's auth store with the snapshot's default organization, whose rows the steps write as `protobase migration`
// recorded it.
const recordedAuth = (auth: AuthTarget | undefined, committed: Snapshot | undefined): AuthTarget | undefined => {
  const recorded = committed?.decisions.organizations.defaultOrganization
  return auth?.organizations && recorded ? { ...auth, organizations: { ...auth.organizations, default: recorded } } : auth
}

// The database's schema as it is, when the snapshot keeps a module the database keeps too by a later change's choice,
// such as one that turned it on and off again before the database applied either: no statement, only the rows that
// record that change, for its sign-off to find.
const keptAnew = (before: Snapshot | undefined, committed: Snapshot | undefined): FrameworkChange | undefined => {
  if (!before || !committed) return
  if (sameJson(reconciledKept(before.decisions.modules.kept, committed), before.decisions.modules.kept)) return
  return { tables: [], objects: [], breaks: [], checks: [], revived: [], next: before }
}

/**
 * Refuses a snapshot that does not record what the config and this version of Protobase need, from the snapshot alone,
 * so `migrate` refuses it before it applies any file.
 */
export const refuseSnapshotBehind = (target: FrameworkTarget, protobaseVersion: string) => {
  const committed = target.snapshot
  if (!committed) return
  if (frameworkChange({ before: committed, auth: target.auth, modules: target.modules, off: undefined, id: committed.endsAt.id, protobaseVersion })) throw new Error(snapshotBehind)
}

/**
 * The framework's steps that bring the database from what its record holds (`recordedSnapshot`) to the project's
 * snapshot, read in `tx`: the same steps `protobase migration` compared, from the models alone, with each module's off
 * choice and the organizations as the snapshot recorded them, and the modules it keeps that the database lacks.
 * Refuses a snapshot that does not record what the config and this version of Protobase need, whatever the database
 * has, and steps that would bring the database anywhere else than the snapshot in what the config needs; the objects
 * the snapshot keeps for older code are recorded as the database has them. `undefined` when the database has the
 * snapshot's schema already; `unrecorded` when the config needs some of it and the project has no snapshot yet, as
 * between the two runs of an import, which leaves the steps for later. `between` are the app's pending files that
 * apply after the tables and before the objects, which the trial of what the steps take runs with them.
 */
export const frameworkSteps = async (tx: ISql, target: FrameworkTarget, protobaseVersion: string, between: readonly Section[] = []): Promise<FrameworkSteps | 'unrecorded' | undefined> => {
  refuseSnapshotBehind(target, protobaseVersion)
  const committed = target.snapshot
  const before = await recordedSnapshot(tx, committed)
  // Without a snapshot no module turned off has a choice recorded for its tables, so the steps wait for one.
  if (!committed && moduleChanges(before, target.auth).off.length > 0) return 'unrecorded'
  const off = recordedOff(committed, before, target.auth)
  const modules = replayedModules(target.modules, committed, before)
  const auth = recordedAuth(target.auth, committed)
  const change = frameworkChange({ before, auth, modules, off, id: committed?.endsAt.id ?? '', protobaseVersion: committed?.protobaseVersion ?? protobaseVersion }) ?? keptAnew(before, committed)
  if (!committed) return change ? 'unrecorded' : undefined
  if (!change) return
  // The organizations are the snapshot's, and each module kept is as the snapshot kept it.
  const kept = reconciledKept(change.next.decisions.modules.kept, committed)
  const decisions = { ...change.next.decisions, organizations: committed.decisions.organizations, modules: { ...change.next.decisions.modules, kept } }
  const switched = moduleChanges(before, target.auth)
  if (!sameDecisions(decisions, committed.decisions, before, [...switched.off, ...switched.revived].map(({ module }) => module))) throw new Error(snapshotBehind)
  // Neither the snapshot's modules nor the database's that the config does not need are held to anything.
  const retired = [...new Set([...retiredModules(committed, target.modules), ...retiredModules(change.next, target.modules)])]
  const needed = (model: Snapshot['model']) => neededModel(heldModel(model, retired), target.modules)
  if (!sameJson(needed(change.next.model), needed(committed.model))) throw new Error(snapshotBehind)
  // Tried as they apply, the app's files `between` the tables and the objects included, so what the objects make again,
  // such as a changed formula's column, is not taken. What an app file among them takes counts too: the steps' row ends
  // their transaction, and older code that a row of that file still matches, such as one inheriting its model, reads
  // only the rows after it.
  const taken = target.contractions ? await target.contractions([...change.tables, ...between, ...change.objects], auth ? droppedTableIds(auth.names) : []) : []
  const breaks = [...change.breaks, ...taken.flatMap(({ name, found }) => found.map((line) => `${name}: ${line}`))]
  const additive = breaks.length === 0
  // The record holds what the steps make: what the config needs as the snapshot has it, and the objects kept for older
  // code as the database has them, which a fresh one never had.
  const model = change.next.model
  // A snapshot that ends at a file, such as a custom migration that renames the auth store, has the file's own row: the
  // steps' row is named after it.
  const named = committed.endsAt.file ? `${committed.endsAt.id}:modules` : committed.endsAt.id
  const id = before === undefined ? named : await freeRecordId(tx, named)
  const record = frameworkRow(id, committed, model, decisions, additive, change.after)
  // The earlier changes that turned a module off with archive or delete, which the record lacks, recorded as applied
  // with this one, before its own row, for each sign-off to find.
  const origins = [...new Set(kept.flatMap(({ off: chosen }) => (chosen && chosen.file !== id ? [chosen.file] : [])))]
  const recorded = before === undefined || origins.length === 0 ? [] : (await tx.unsafe<{ id: string }[]>(`select id from ${recordTable} where id = any($1)`, [origins])).map((row) => row.id)
  const signed = origins.filter((origin) => !recorded.includes(origin)).map((origin) => frameworkRow(origin, committed, model, decisions, additive, undefined))
  return { ...change, breaks, record, signed }
}

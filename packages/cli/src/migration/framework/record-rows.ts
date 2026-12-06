import { modelHash, schemaModules, type ModuleModel, type ModulesModel, type SchemaModuleId } from '@protobase/server/internal'
import type { RecordRow } from '../record/record-block'
import { sameJson } from '../snapshot/same-json'
import type { Snapshot } from '../snapshot/snapshot-file'

// The rows `migrate` inserts into the record for the framework's steps: one once its tables are applied, when objects
// on the app's tables follow them, so a run stopped between the two goes on from there, and one once all of it is.

type Resources = NonNullable<ModuleModel['resources']>
type Entry = Resources[string][string]

// Whether the tables' statements left `had` as `entry` has it: the same statements on the same table and column, a
// table named without a schema being in `public`, as the module's difference compares them.
const sameObjects = (had: Entry, entry: Entry) =>
  had.version === entry.version &&
  had.digest === entry.digest &&
  had.table.name === entry.table.name &&
  (had.table.schema ?? 'public') === (entry.table.schema ?? 'public') &&
  had.column === entry.column

// The objects of each resource the database has once the tables are applied: those it had before that stay as they
// were, under the same key, or under another one at the same place when the replaceable has no `drop`, as a field
// renamed over the same column keeps its column, while the tables' statements removed the others, a rollup's under
// another key among them, whose new ones the objects write.
const keptResources = (id: SchemaModuleId, before: Resources | undefined, next: Resources | undefined): Resources | undefined => {
  const dropping = (name: string) => schemaModules[id].resourceReplaceables.find((replaceable) => replaceable.name === name)?.drop !== undefined
  const stays = (name: string, key: string, entry: Entry) => {
    const had = before?.[name] ?? {}
    if (had[key]) return sameObjects(had[key], entry)
    return !dropping(name) && Object.entries(had).some(([other, found]) => other !== key && !next?.[name]?.[other] && sameObjects(found, entry))
  }
  const kept = Object.fromEntries(Object.entries(next ?? {}).map(([name, entries]) => [name, Object.fromEntries(Object.entries(entries).filter(([key, entry]) => stays(name, key, entry)))]))
  const used = Object.fromEntries(Object.entries(kept).filter(([, entries]) => Object.keys(entries).length > 0))
  return Object.keys(used).length > 0 ? used : undefined
}

/** The model of `next` as the database has it once the framework's tables are applied, before the objects on the app's tables. */
export const tablesModel = (before: Snapshot | undefined, next: Snapshot): Snapshot['model'] => {
  const modules: ModulesModel = Object.fromEntries(
    Object.entries(next.model.modules ?? {}).map(([id, model]) => {
      const { resources, ...rest } = model!
      const kept = keptResources(id as SchemaModuleId, before?.model.modules?.[id as keyof ModulesModel]?.resources, resources)
      return [id, { ...rest, ...(kept && { resources: kept }) }]
    }),
  )
  return { ...(next.model.auth && { auth: next.model.auth }), ...(next.model.modules && { modules }) }
}

/** A row that records `model` under `id`, what the snapshot decided, and whether it is additive, with what runs once it commits. */
export const frameworkRow = (id: string, committed: Snapshot, model: Snapshot['model'], decisions: Snapshot['decisions'], additive: boolean, afterSql: string | undefined): RecordRow => ({
  id,
  number: null,
  name: `protobase ${committed.protobaseVersion}`,
  protobaseVersion: committed.protobaseVersion,
  // The snapshot's own model when it is the whole of it, which the server's startup compares as written.
  model: { model, modelHash: sameJson(model, committed.model) ? committed.modelHash : modelHash(model), physical: committed.physical },
  decisions,
  additive,
  completed: afterSql === undefined,
  ...(afterSql !== undefined && { afterSql }),
})

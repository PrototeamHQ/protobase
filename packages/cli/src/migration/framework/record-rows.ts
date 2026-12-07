import { modelHash, schemaModules, type ModuleModel, type ModulesModel, type SchemaModuleId } from '@protobase/server/internal'
import type { RecordRow } from '../record/record-block'
import { sameJson } from '../snapshot/same-json'
import type { Snapshot } from '../snapshot/snapshot-file'

// The rows `migrate` inserts into the record for the framework's steps: one once its tables are applied, when objects
// on the app's tables follow them, so a run stopped between the two goes on from there, and one once all of it is.

type Resources = NonNullable<ModuleModel['resources']>
type Entry = Resources[string][string]

// Whether two entries are on the same table and column, a table named without a schema being in `public`, as the
// module's difference compares them.
const samePlace = (had: Entry, entry: Entry) => had.table.name === entry.table.name && (had.table.schema ?? 'public') === (entry.table.schema ?? 'public') && had.column === entry.column

// Whether the tables' statements left `had` as `entry` has it: the same statements at the same place.
const sameObjects = (had: Entry, entry: Entry) => had.version === entry.version && had.digest === entry.digest && samePlace(had, entry)

// The objects of each resource the database has once the tables are applied: those it had before that stay as they
// were, under the same key, or under another one at the same place when the replaceable has no `drop`, as a field
// renamed over the same column keeps its column; and those whose statements changed at the same place, which stay as
// they were until the objects' statements write them again, unless the tables' statements remove them first
// (`replace`). Those moved to another place stay recorded at the place they had: as they were when the replaceable has
// no `drop`, as a formula's column stays on the table it was on; without a digest when the tables' statements dropped
// them, as a baseline records objects that differ from those the resource needs, so a run stopped before the objects
// writes them again, wherever the resource is then, a resource that only keeps them among them, whose objects are
// written only to follow an entry. The tables' statements removed the others, a rollup's under another key among
// them, whose new ones the objects write.
const keptResources = (id: SchemaModuleId, before: Resources | undefined, next: Resources | undefined): Resources | undefined => {
  const replaceable = (name: string) => schemaModules[id].resourceReplaceables.find((found) => found.name === name)
  const installed = (name: string, key: string, entry: Entry): Entry | undefined => {
    const had = before?.[name] ?? {}
    const found = had[key]
    if (found && sameObjects(found, entry)) return entry
    if (found && !samePlace(found, entry)) return replaceable(name)?.drop ? { ...found, digest: '' } : found
    if (found) return replaceable(name)?.replace ? undefined : found
    if (replaceable(name)?.drop) return
    return Object.entries(had).some(([other, at]) => other !== key && !next?.[name]?.[other] && sameObjects(at, entry)) ? entry : undefined
  }
  const resource = (name: string, entries: Record<string, Entry>) =>
    Object.fromEntries(Object.entries(entries).flatMap(([key, entry]) => {
      const found = installed(name, key, entry)
      return found ? [[key, found]] : []
    }))
  const kept = Object.fromEntries(Object.entries(next ?? {}).map(([name, entries]) => [name, resource(name, entries)]))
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

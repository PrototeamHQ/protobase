import type { ModuleTargets, SchemaModuleId } from '@protobase/server/internal'
import type { Snapshot } from '../snapshot/snapshot-file'

// What `migrate` replays the project's snapshot with, beside the config: the modules it keeps that the config no longer
// needs, and what of its model the database can be held to.

/**
 * The schema modules to bring the database to: the config's, and those the snapshot keeps though the config no longer
 * needs them that the database lacks, such as a fresh one, made as they were kept, without the objects of any resource.
 */
export const replayedModules = (modules: ModuleTargets, committed: Snapshot | undefined, before: Snapshot | undefined): ModuleTargets => {
  const kept = Object.entries(committed?.model.modules ?? {}).filter(([id]) => !modules[id as SchemaModuleId] && !before?.model.modules?.[id as SchemaModuleId])
  return { ...modules, ...Object.fromEntries(kept.map(([id, model]) => [id, { names: model!.names ?? {}, resources: {} }])) }
}

/** The schema modules the snapshot keeps though the config no longer needs them, which nothing reads. */
export const retiredModules = (committed: Snapshot, modules: ModuleTargets) =>
  (Object.keys(committed.model.modules ?? {}) as SchemaModuleId[]).filter((id) => !modules[id])

/**
 * The model the database is held to: `model` but for the modules the snapshot keeps that the config no longer needs
 * (`retired`), which stay as the database has them, a fresh one making them at this version's last step without the
 * objects of any resource, while the snapshot keeps them at the step and with the objects they were left at.
 */
export const heldModel = (model: Snapshot['model'], retired: readonly SchemaModuleId[]): Snapshot['model'] => {
  const modules = Object.fromEntries(Object.entries(model.modules ?? {}).filter(([id]) => !retired.includes(id as SchemaModuleId)))
  return { ...(model.auth && { auth: model.auth }), ...(Object.keys(modules).length > 0 && { modules }) }
}

/**
 * `model` with only the objects of resources the config needs, from `targets`: without those the snapshot keeps for
 * older code, of a resource the config no longer needs them for or no longer names, which a fresh database never had,
 * and without a group or `resources` that leaves empty, as a module's difference leaves them out.
 */
export const neededModel = (model: Snapshot['model'], targets: ModuleTargets): Snapshot['model'] => {
  if (!model.modules) return model
  const modules = Object.fromEntries(
    Object.entries(model.modules).map(([id, module]) => {
      const { resources, ...rest } = module!
      const inputs = targets[id as SchemaModuleId]?.resources ?? {}
      const groups = Object.entries(resources ?? {})
        .map(([name, entries]) => [name, Object.fromEntries(Object.entries(entries).filter(([key]) => inputs[name]?.[key] !== undefined && !inputs[name]![key]!.kept))] as const)
        .filter(([, entries]) => Object.keys(entries).length > 0)
      return [id, { ...rest, ...(groups.length > 0 && { resources: Object.fromEntries(groups) }) }]
    }),
  )
  return { ...model, modules }
}

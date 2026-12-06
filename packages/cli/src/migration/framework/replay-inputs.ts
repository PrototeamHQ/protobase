import type { KeptModule, ModuleId, ModuleTargets, SchemaModuleId } from '@protobase/server/internal'
import type { OffChoices } from '../snapshot/auth-difference'
import type { AuthTarget } from '../snapshot/auth-target'
import { moduleChanges } from '../snapshot/module-changes'
import { sameJson } from '../snapshot/same-json'
import { snapshotFile, type Snapshot } from '../snapshot/snapshot-file'

// What `migrate` replays the project's snapshot with, beside the config: the choices it recorded, the modules it keeps
// that the config no longer needs, and which of its decisions the database can be held to.

const noDecisions: Snapshot['decisions'] = { modules: { kept: [], archived: [] }, organizations: { everOn: false, defaultOrganization: null } }

/**
 * What a row of the record decided, for one that records none, as a row of a file Protobase wrote before it applied its
 * own steps: the snapshot's decisions, but for the modules the row has on, which it neither keeps nor archives.
 */
export const rowDecisions = (model: Snapshot['model'], committed: Snapshot | undefined): Snapshot['decisions'] => {
  const decisions = committed?.decisions ?? noDecisions
  const on = Object.keys(model.auth?.modules ?? {})
  const off = <T extends { module: ModuleId }>(entries: readonly T[]) => entries.filter(({ module }) => !on.includes(module))
  return { ...decisions, modules: { kept: off(decisions.modules.kept), archived: off(decisions.modules.archived) } }
}

/**
 * What the snapshot chose for the tables of each sign-in module the config turns off since `before`, with the change
 * that recorded the choice: archive or delete as its kept entry records them, otherwise keep under the snapshot's own
 * change. A module the snapshot keeps no entry of has none, which the steps refuse.
 */
export const recordedOff = (committed: Snapshot | undefined, before: Snapshot | undefined, auth: AuthTarget | undefined): OffChoices | undefined => {
  if (!committed) return
  const choices = moduleChanges(before, auth).off.flatMap(({ module }) => {
    const kept = committed.decisions.modules.kept.find((entry) => entry.module === module)
    return kept ? [[module, kept.off ? { choice: kept.off.choice, file: kept.off.file } : { choice: 'keep' as const, file: committed.endsAt.id }] as const] : []
  })
  return Object.fromEntries(choices)
}

/**
 * The modules the database keeps once the steps are applied, each as the snapshot kept it: its tables, and the choice
 * for them with the change that made it and the columns it retires as that change found them, which a module turned
 * off by a later change no longer names, and which a change since may have made again, such as archive after keep.
 * Refuses a module the snapshot kept at another step than the database has, whose steps between no step of a module
 * that is off applies.
 */
export const reconciledKept = (kept: readonly KeptModule[], committed: Snapshot): KeptModule[] =>
  kept.map((entry) => {
    const recorded = committed.decisions.modules.kept.find(({ module }) => module === entry.module)
    if (!recorded) return entry
    if (recorded.step !== entry.step) {
      throw new Error(`${snapshotFile} keeps ${entry.module} at step ${recorded.step} and the database has it at step ${entry.step}, which no step of a module that is off brings it to: turn it on again, run \`protobase migration\` and \`protobase migrate\`, then turn it off`)
    }
    return recorded
  })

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

/** An entry of a resource's objects in a module: the module, the replaceable and the resource's key. */
export type ResourceKey = { id: SchemaModuleId; name: string; key: string }

/**
 * The objects the snapshot keeps for older code of a resource the config still names but no longer needs them for, in
 * a module it still needs, that neither the database had nor the steps make, as on a fresh database, which never had
 * the code they were kept for.
 */
export const unbuiltKept = (committed: Snapshot['model'], next: Snapshot['model'], before: Snapshot | undefined, modules: ModuleTargets): ResourceKey[] =>
  Object.entries(committed.modules ?? {}).flatMap(([id, model]) =>
    Object.entries(model!.resources ?? {}).flatMap(([name, entries]) =>
      Object.keys(entries)
        .filter((key) => {
          const module = id as SchemaModuleId
          const had = (model: Snapshot['model'] | undefined) => model?.modules?.[module]?.resources?.[name]?.[key] !== undefined
          return modules[module]?.resources[name]?.[key]?.kept === true && !had(next) && !had(before?.model)
        })
        .map((key) => ({ id: id as SchemaModuleId, name, key })),
    ),
  )

/** `model` without the entries of `unbuilt` (`unbuiltKept`). */
export const withoutUnbuilt = (model: Snapshot['model'], unbuilt: readonly ResourceKey[]): Snapshot['model'] => {
  if (unbuilt.length === 0) return model
  const left = (id: string, name: string, entries: Record<string, unknown>) => Object.fromEntries(Object.entries(entries).filter(([key]) => !unbuilt.some((found) => found.id === id && found.name === name && found.key === key)))
  const modules = Object.fromEntries(
    Object.entries(model.modules ?? {}).map(([id, module]) => {
      const resources = module!.resources && Object.fromEntries(Object.entries(module!.resources).map(([name, entries]) => [name, left(id, name, entries)]))
      return [id, { ...module!, ...(resources && { resources }) }]
    }),
  )
  return { ...model, ...(model.modules && { modules }) }
}

/** The model the record holds once the steps are applied: the snapshot's, with the database's own `retired` modules. */
export const recordedModel = (committed: Snapshot['model'], next: Snapshot['model'], retired: readonly SchemaModuleId[]): Snapshot['model'] => {
  const held = heldModel(committed, retired)
  const own = Object.fromEntries(retired.flatMap((id) => (next.modules?.[id] ? [[id, next.modules[id]]] : [])))
  const modules = { ...held.modules, ...own }
  return { ...held, ...(Object.keys(modules).length > 0 && { modules }) }
}

// The modules whose decisions the database can be held to: those it has on, keeps or archived, and those the steps switch.
const knownModules = (before: Snapshot | undefined, switched: readonly ModuleId[]) =>
  new Set<ModuleId>([
    ...(Object.keys(before?.model.auth?.modules ?? {}) as ModuleId[]),
    ...(before?.decisions.modules.kept ?? []).map(({ module }) => module),
    ...(before?.decisions.modules.archived ?? []).map(({ module }) => module),
    ...switched,
  ])

/**
 * Whether the decisions the steps bring the database to are the snapshot's: what it says of organizations and external
 * relations, and the modules kept or archived among those the database knows (`knownModules`). A module the snapshot
 * keeps whose tables the database never had, such as a fresh one, is not held against it.
 */
export const sameDecisions = (next: Snapshot['decisions'], committed: Snapshot['decisions'], before: Snapshot | undefined, switched: readonly ModuleId[]) => {
  const known = knownModules(before, switched)
  const held = (decisions: Snapshot['decisions']) => ({
    ...decisions,
    modules: { kept: decisions.modules.kept.filter(({ module }) => known.has(module)), archived: decisions.modules.archived.filter(({ module }) => known.has(module)) },
  })
  return sameJson(held(next), held(committed))
}

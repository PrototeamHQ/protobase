import type { ModuleId, ModuleTargets, SchemaModuleId } from '@protobase/server/internal'
import type { OffChoices } from '../snapshot/auth-difference'
import type { AuthTarget } from '../snapshot/auth-target'
import { moduleChanges } from '../snapshot/module-changes'
import { sameJson } from '../snapshot/same-json'
import type { Snapshot } from '../snapshot/snapshot-file'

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
 * The schema modules to bring the database to: the config's, and those the snapshot keeps though the config no longer
 * needs them that the database lacks, such as a fresh one, made as they were kept, without the objects of any resource.
 */
export const replayedModules = (modules: ModuleTargets, committed: Snapshot | undefined, before: Snapshot | undefined): ModuleTargets => {
  const kept = Object.entries(committed?.model.modules ?? {}).filter(([id]) => !modules[id as SchemaModuleId] && !before?.model.modules?.[id as SchemaModuleId])
  return { ...modules, ...Object.fromEntries(kept.map(([id, model]) => [id, { names: model!.names ?? {}, resources: {} }])) }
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

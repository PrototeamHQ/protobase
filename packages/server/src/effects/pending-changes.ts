import type { Db } from '@protobase/query'
import { evaluateFilter, type EffectModel, type ResourceModel } from '@protobase/schema'
import { checkEventFilter } from '@protobase/schema/internal'
import type { ResourceChange } from '../changes/resource-change'
import type { Row } from '../types'

/**
 * A change as a source of changes delivers it to the effects: one record's change, by field name, without sensitive
 * fields, and its `sequence`, which grows with every change of a record, so a change delivered again or late is dropped.
 */
export type SourceChange = Pick<ResourceChange, 'resource' | 'key' | 'before' | 'after' | 'changed' | 'sequence'>

/**
 * Where the effects take their changes from: called by a source of changes in the transaction that records how far it
 * got, such as the dispatch that deletes the outbox rows it read, so each change is taken once, or again harmlessly.
 */
export type EffectsIntake = (trx: Db, changes: readonly SourceChange[]) => Promise<void>

/** The net change of one record an effect has still to act on, as `effects.pending` keeps it. */
export type PendingChange = { effect: string; key: string; before: Row | null; after: Row | null; sequence: string }

/** An effect of a resource, as the intake weighs a change against it. */
export type WatchedEffect = { resource: string; effect: EffectModel; owns: (record: Row | undefined) => boolean }

/**
 * Whether a record owns the outside objects of `effect`: it exists, is not soft deleted, and meets the effect's `when`.
 * Checks the filter once, here.
 */
export const ownership = (model: ResourceModel, effect: EffectModel) => {
  const when = effect.when === undefined ? undefined : checkEventFilter(model, effect.when).filter
  if (effect.when !== undefined && !when) throw new Error(`Resource "${model.name}": effect "${effect.name}" has a when that is not a filter`)
  return (record: Row | undefined) => record !== undefined && (!model.softDelete || record[model.softDelete] == null) && (!when || evaluateFilter(when, record) === true)
}

/**
 * The changes the effects act on, one per effect and record, in the order they first changed: a record that came to own
 * an outside object, stopped owning it, or changed a field in the effect's `on` while it owned it. Several changes of
 * one record fold into one, from the first's `before` to the last's `after`.
 */
export const pendingChanges = (watched: readonly WatchedEffect[], changes: readonly SourceChange[]): PendingChange[] => {
  const folded = new Map<string, PendingChange>()
  for (const change of changes) {
    for (const { resource, effect, owns } of watched) {
      if (resource !== change.resource) continue
      const before = owns(change.before) ? change.before! : null
      const after = owns(change.after) ? change.after! : null
      if (!before && !after) continue
      if (before && after && !change.changed.some((field) => effect.on.includes(field))) continue
      const id = JSON.stringify([effect.name, change.key])
      const earlier = folded.get(id)
      folded.set(id, { effect: effect.name, key: change.key, before: earlier ? earlier.before : before, after, sequence: change.sequence })
    }
  }
  return [...folded.values()]
}

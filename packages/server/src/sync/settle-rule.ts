import type { SyncConflict } from '@protobase/schema'
import type { SyncEvent } from './sync-log'
import type { Synced } from './synced'

/** Where a change made here is: `waiting` to be sent, `sending`, `confirmed` by the source, or waiting for a person. */
export type PendingState = 'waiting' | 'sending' | 'confirmed' | 'conflict' | 'failed'

/** A change made here beside the value a read brought for its field. */
export type Met = {
  state: PendingState
  /** Whether the value is ours, the one ours was made from, or the source's that is kept beside ours already. */
  isOurs: boolean
  isOld: boolean
  isKept: boolean
  /** Whether a value of the source is kept beside ours. */
  hasKept: boolean
  /** Whether the read was asked for before the source took our last value, or so soon after that it may still show the one before. */
  stale: boolean
  late: boolean
}

/**
 * What becomes of the change: `over`, and the value is taken, or ours stays, as it is or in another state, with the
 * value as what ours is made from (`old_value`) or as what the source has instead (`source_value`).
 */
export type Settled = { over: boolean; becomes?: { state: 'waiting' | 'conflict' | 'failed'; takes?: 'old_value' | 'source_value' }; event?: SyncEvent }

/**
 * The rule for one field: the values decide, never whose clock is later. The value ours was made from means nobody else
 * changed it. Any other means both did, which `conflict` decides, but for a change on its way, which is decided once it
 * arrived, and one the source refused, which its author has to see.
 */
export const settle = ({ state, isOurs, isOld, isKept, hasKept, stale, late }: Met, conflict: SyncConflict): Settled => {
  if (state === 'sending' || stale) return { over: false }
  if (isOurs) return { over: true, ...(state !== 'confirmed' && { event: 'same' }) }
  if (state === 'confirmed') return { over: !(isOld && late) }
  if (isOld) {
    if (state === 'conflict') return { over: false, becomes: { state: 'waiting' }, event: 'over' }
    return { over: false, ...(hasKept && { becomes: { state } }) }
  }
  if (conflict === 'theirs') return { over: true, event: 'kept_theirs' }
  // Sent once its author corrects it, over what the source has by then.
  if (conflict === 'ours' && state === 'failed') return { over: false, becomes: { state, takes: 'old_value' } }
  if (conflict === 'ours') return { over: false, becomes: { state: 'waiting', takes: 'old_value' }, event: 'kept_ours' }
  if (isKept && state !== 'waiting') return { over: false }
  return { over: false, becomes: { state: state === 'failed' ? 'failed' : 'conflict', takes: 'source_value' }, event: 'conflict' }
}

/** What happens to a conflict of this field: its own rule, else the resource's, else the source's. */
export const conflictOf = ({ sync }: Synced, name: string): SyncConflict => {
  const rule = sync.map[name]
  return (typeof rule === 'object' ? rule.conflict : undefined) ?? sync.push?.conflict ?? sync.source.conflict ?? 'ask'
}

import type { SyncUser } from './people-types'
import type { SyncRequest, SyncRow } from './request-types'

/**
 * What happens to a change made here when the source got another value for the same field meanwhile: `theirs` drops
 * ours, `ours` sends ours over it, and `ask` keeps both until a person chooses.
 */
export type SyncConflict = 'theirs' | 'ours' | 'ask'

/** A change of one record to send: only what changed, as the source's row has it. Where the source has `users`, one person's. */
export type SyncChange = {
  /** The source's id of the record. */
  key: string
  /** The changed values, at the paths the map reads them from. */
  body: SyncRow
  /** Whose change it is, when they are known in the source. */
  user?: SyncUser
}

/** A record made here to send. */
export type SyncCreation = {
  /** An id for the record, the same on every try, so a source that takes it makes the record once. */
  id: string
  /** Its values, at the paths the map reads them from. */
  body: SyncRow
  /** Who made it, when they are known in the source. */
  user?: SyncUser
}

/** Why the source refused a change. */
export type SyncRefusal = {
  /** What people read, such as `Score must be between 0 and 100`. */
  reason: string
  /** The reasons of the fields it names, by their path in the source's row; the other fields are sent again without them. */
  fields?: Record<string, string>
}

/** How the changes made here are sent to the source. */
export type SyncPush = {
  /** The request that changes a record. */
  update: (change: SyncChange) => SyncRequest
  /** How a record made here is made in the source. Without it, such records stay here. */
  create?: {
    /** The request that makes it. */
    request: (record: SyncCreation) => SyncRequest
    /** Where the answer has the source's id of it. */
    key: string
  }
  /** Reads why a change was refused from the source's answer. Without it the text of the answer is the reason, for every field sent. */
  refusal?: (answer: { status: number; body: any }) => SyncRefusal | undefined
  /** What happens to a conflict of a field whose rule does not say. Default the source's. */
  conflict?: SyncConflict
}

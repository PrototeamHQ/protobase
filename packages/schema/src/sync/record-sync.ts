/** Why the source did not take a change: the value is `invalid` there, its author `forbidden` to make it, the record `gone`, or the source `failing` on it each time. */
export type SyncRefused = 'invalid' | 'forbidden' | 'gone' | 'failing'

/** A change of one field made here that the source does not have yet. */
export type SyncItem = {
  /** The field. */
  field: string
  /** `waiting` to be sent, `sending`, or waiting for a person: both sides changed it (`conflict`), or the source did not take it (`failed`). */
  state: 'waiting' | 'sending' | 'conflict' | 'failed'
  /** Why the source did not take it, for a `failed` one. */
  refusal: SyncRefused | null
  /** What the source said of that. */
  reason: string | null
  /** Whether whoever made it wants to see no more of that; it stays in the admins' list. */
  ignored: boolean
  /** The value it was made from. */
  old_value: unknown
  /** The value it has here. */
  new_value: unknown
  /** The value the source has now. */
  source_value: unknown
  /** Who made it. */
  changed_by: { id: string; name?: string } | null
  /** When. */
  changed_at: string
  /** Who changed the source's record last, as the source tells it: the record, not this field. */
  source_by: string | null
  /** When the source's record was last changed, as the source tells it: the record, not this field. */
  source_at: string | null
}

/** The changes of a record that its source does not have yet. */
export type RecordSync = {
  /** The source, by its name in the config. */
  source: string
  /** Whether they wait until the source works again. */
  held: boolean
  /** Whether the source has the record: one made here is not there until it is sent. */
  in_source: boolean
  /** The changes, by field. */
  items: SyncItem[]
}

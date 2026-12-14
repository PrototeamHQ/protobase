import { rowValues } from './row-values'
import type { RealtimeChangeEvent, RealtimeChangePayload } from './realtime-types'

/**
 * One change of a live query's entry, as the changes service writes it: the row's key, its `new` and `old` columns,
 * as far as the read's fields go, and what it did to the query (`enter`, `update` or `leave`), values as text.
 */
export type EntryChange = {
  operation: string
  key: Record<string, unknown>
  new?: Record<string, unknown>
  old?: Record<string, unknown>
  subscriptions?: { id: number; effect: string }[]
}

// An insert, or an update of a row the query has in now, whether it was in before or not, is what realtime-js hears
// of as the filter holds for the new row; an update that takes the row out of the query is not, as there.
const eventOf = (change: EntryChange): RealtimeChangeEvent | undefined => {
  const effect = change.subscriptions?.[0]?.effect
  if (change.operation === 'insert') return 'INSERT'
  if (change.operation === 'update') return effect === 'leave' ? undefined : 'UPDATE'
  if (change.operation === 'delete') return 'DELETE'
  return
}

/** A table as a listener's payloads name it, with the type of each column its reader may select. */
export type ChangeTable = { schema: string; name: string; columns: Readonly<Record<string, string>> }

/**
 * The change of `table`, its values typed by its columns' types, as realtime-js hands it to a `postgres_changes`
 * listener, received at `at`, or undefined for one it would not hear of. `new` is the whole row the read's fields
 * give; `old` is the row before, with replica identity full, and otherwise the key alone for a delete and nothing for
 * an update, as on a table without it.
 */
export const changePayload = (table: ChangeTable, change: EntryChange, at: Date): RealtimeChangePayload | undefined => {
  const eventType = eventOf(change)
  if (!eventType) return
  const key = rowValues(table.columns, change.key)
  const before = change.old ? { ...key, ...rowValues(table.columns, change.old) } : eventType === 'DELETE' ? key : {}
  return {
    schema: table.schema,
    table: table.name,
    commit_timestamp: at.toISOString(),
    eventType,
    new: eventType === 'DELETE' ? {} : { ...key, ...rowValues(table.columns, change.new) },
    old: eventType === 'INSERT' ? {} : before,
    errors: null,
  }
}

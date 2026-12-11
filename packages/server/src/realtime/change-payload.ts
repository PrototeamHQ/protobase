import type { Entry } from '../registry'
import type { ChangeColumn, SeenRow } from './change-checker'
import type { Notice } from './notice-feed'
import type { ChangeEvent } from './postgres-changes'
import { schemaOf } from './postgres-changes'

/** The payload of a `postgres_changes` message, as Supabase Realtime sends it: the bindings it is for and the change. */
export type ChangePayload = {
  ids: number[]
  data: {
    schema: string
    table: string
    commit_timestamp: string
    type: ChangeEvent
    columns: ChangeColumn[]
    record?: SeenRow['record']
    old_record?: SeenRow['oldRecord']
    errors: null
  }
}

/**
 * What a notice is to a database client: a row inserted is an INSERT; one updated, a soft delete or undelete included,
 * an UPDATE; one deleted a DELETE, but of a resource with a soft delete, whose row is then gone and sends nothing.
 */
export const eventOf = (entry: Entry, notice: Notice): ChangeEvent => {
  if (notice.operation === 'create') return 'INSERT'
  if (notice.operation === 'delete' && !entry.model.softDelete) return 'DELETE'
  return 'UPDATE'
}

/**
 * The change for bindings `ids`. An insert or update carries the row as it is now, several changes since the last
 * poll showing its latest state each time, and `old_record` its key alone, as Supabase does without replica identity
 * full. A delete carries the key alone. `commit_timestamp` is when the change committed.
 */
export const changePayload = (entry: Entry, notice: Notice, type: ChangeEvent, columns: ChangeColumn[], row: SeenRow, ids: number[]): ChangePayload => ({
  ids,
  data: {
    schema: schemaOf(entry),
    table: entry.model.table.name,
    commit_timestamp: notice.at,
    type,
    columns,
    ...(type !== 'DELETE' && { record: row.record }),
    ...(type !== 'INSERT' && { old_record: row.oldRecord }),
    errors: null,
  },
})

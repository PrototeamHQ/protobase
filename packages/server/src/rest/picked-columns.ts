import type { GuardedTable } from './encrypted-columns'
import { restError } from './rest-error'

/**
 * Refuses a write of a column whose relation says which records may be picked (`.picks()`), for any resource over the
 * table: this API writes the table with plain SQL, which asks no role in the picked record's organization.
 */
export const refusePickedWrite = (table: GuardedTable, columns: readonly string[]) => {
  const picked = new Set(table.models.flatMap((model) => Object.values(model.fields).filter((field) => field.relation?.picks).flatMap(({ column, relation }) => [column, ...relation!.columns])))
  const written = columns.find((column) => picked.has(column))
  if (written !== undefined) {
    throw restError(400, 'picked-column', `Column '${written}' of '${table.name}' takes only the records the caller may pick: it cannot be written here`, null, 'Write it through /api/v1')
  }
}

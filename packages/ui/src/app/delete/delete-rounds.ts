import { isApiError } from '@protobase/client'
import type { TreeRecord } from './blocking-tree'

/** A record the API refused to delete, and what it said. */
export type DeleteFailure = { record: TreeRecord; message: string }

/**
 * Deletes the tree's records round by round, each round's at once, through `remove`, so no record goes while another
 * still points at it; `onDeleted` hears each record deleted. A record the API refuses, as one the user may not delete, is kept and
 * the rest go on; it gives the refusals. Any other error stops it.
 */
export const deleteInRounds = async (order: string[][], records: TreeRecord[], remove: (record: TreeRecord) => Promise<void>, onDeleted: (record: TreeRecord) => void) => {
  const byId = new Map(records.map((record) => [record.id, record]))
  const failures: DeleteFailure[] = []
  for (const round of order) {
    await Promise.all(round.map(async (id) => {
      const record = byId.get(id)!
      const refused = await remove(record).then(() => undefined, (error: unknown) => {
        if (!isApiError(error)) throw error
        return error.message
      })
      if (refused === undefined) onDeleted(record)
      else failures.push({ record, message: refused })
    }))
  }
  return failures
}

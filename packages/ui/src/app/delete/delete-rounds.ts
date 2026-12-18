import { isApiError } from '@protobase/client'
import type { TreeRecord } from './blocking-tree'

/** A record the API refused to delete, and what it said. */
export type DeleteFailure = { record: TreeRecord; message: string }

/**
 * Deletes the tree's records round by round, each round's at once, through `remove`, so no record goes while another
 * still points at it; `onDone` hears each attempt. A record the API refuses, as one the user may not delete, is kept and
 * the rest go on; it gives the refusals. Any other error stops it.
 */
export const deleteInRounds = async (order: string[][], records: TreeRecord[], remove: (record: TreeRecord) => Promise<void>, onDone: () => void) => {
  const byId = new Map(records.map((record) => [record.id, record]))
  const failures: DeleteFailure[] = []
  for (const round of order) {
    await Promise.all(round.map(async (id) => {
      const record = byId.get(id)!
      await remove(record).catch((error: unknown) => {
        if (!isApiError(error)) throw error
        failures.push({ record, message: error.message })
      })
      onDone()
    }))
  }
  return failures
}

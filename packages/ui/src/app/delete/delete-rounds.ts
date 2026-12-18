import type { TreeRecord } from './blocking-tree'

/**
 * Deletes the tree's records round by round, each round's at once, through `remove`, so no record goes while another
 * still points at it; `onDeleted` hears each one. Stops at the first refusal, which it rethrows.
 */
export const deleteInRounds = async (order: string[][], records: TreeRecord[], remove: (record: TreeRecord) => Promise<void>, onDeleted: () => void) => {
  const byId = new Map(records.map((record) => [record.id, record]))
  for (const round of order) {
    await Promise.all(round.map(async (id) => {
      await remove(byId.get(id)!)
      onDeleted()
    }))
  }
}

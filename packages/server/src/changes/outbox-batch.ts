/** An outbox row by its place: its transaction, and what its `old` and `new` take as stored. */
export type OutboxSize = { id: string; transaction: string; size: number }

/**
 * The ids of the first rows, in id order, until the ones before take `bytes`, the first always, and then on to the last
 * row of each transaction among them, so the changes of a transaction coalesce together.
 */
export const batchIds = (rows: readonly OutboxSize[], bytes: number) => {
  const last = new Map(rows.map((row, index) => [row.transaction, index]))
  let end = 0
  let needed = 0
  let total = 0
  for (; end < rows.length; end++) {
    if (end > needed && total >= bytes) break
    needed = Math.max(needed, last.get(rows[end]!.transaction)!)
    total += rows[end]!.size
  }
  return rows.slice(0, end).map((row) => row.id)
}

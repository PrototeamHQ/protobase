import { arrayMove } from '@dnd-kit/sortable'
import type { Client } from '@protobase/client'
import type { KeyValue } from '@protobase/schema'

/** A record dropped while re-ranking: the records as the API gives them, in the order the drop leaves them, and its place among them, 0 the first. */
export type Drop = { record: Record<string, unknown>; order: Record<string, unknown>[]; index: number }

/** Where a re-ranked record may land: why `drop.record` may not be at `drop.index`, or nothing when it may. */
export type DropRule = (drop: Drop) => string | undefined

/**
 * Where the record at `from` of `records` lands when dropped at `to`: there when `rule` allows it, else at the first
 * place below that it allows, with the reason it refused `to`. With none below, it stays at `from`, with that reason.
 */
export const allowedDrop = (records: Record<string, unknown>[], from: number, to: number, rule: DropRule): { to: number; reason?: string } => {
  const record = records[from]!
  let reason: string | undefined
  for (let index = to; index < records.length; index++) {
    const refused = rule({ record, order: arrayMove(records, from, index), index })
    if (refused === undefined) return { to: index, ...(reason !== undefined && { reason }) }
    reason ??= refused
  }
  return { to: from, reason: reason! }
}

/** What a list's drop rule is asked: the dropped record's key, the keys of the list in its order before the drop, and the place it was dropped at, 0 the first. */
export type RuleQuestion = { key: KeyValue | readonly KeyValue[]; keys: Array<KeyValue | readonly KeyValue[]>; index: number }

/**
 * Where the list's drop rule, the API function its `drag.rule` names, lets a record land: one call with the drop, whose
 * answer is the place it may land at, the place it was dropped at or another, and why when another. An answer without a
 * whole `index` in the list is refused.
 */
export const ruledPlace = async (client: Client, rule: string, question: RuleQuestion): Promise<{ index: number; reason?: string }> => {
  const answer = await client.invoke<{ index?: unknown; reason?: unknown }>(rule, { method: 'POST', body: question })
  const { index, reason } = answer ?? {}
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= question.keys.length) throw new Error(`The drop rule ${rule} answered no place in the list: it answers { index, reason? }`)
  return { index, ...(typeof reason === 'string' && { reason }) }
}

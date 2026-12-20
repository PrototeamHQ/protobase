import { distinctReasons, heldDisables, type ActionDisable } from '../action-disable'
import { itemRecord } from './list-records'

/**
 * Why an `Action` block's `disable` holds its action back, as its button shows: on `record`, the one around it; in a
 * list, `around`, while it leaves no record ready, or with `all` while any record is not. The text cannot tell where
 * the view's own `when` holds, so only the block's conditions count.
 */
export const disabledReasons = (disable: ActionDisable[] | undefined, all: boolean, record: Record<string, unknown> | undefined, around: unknown[] | undefined): string[] => {
  if (!disable) return []
  if (around === undefined) return distinctReasons(heldDisables(disable, record))
  const held = around.map((item) => heldDisables(disable, itemRecord(item)))
  const waiting = held.filter((entry) => entry.length > 0)
  if (waiting.length === 0 || (!all && waiting.length < held.length)) return []
  return distinctReasons(waiting.flat())
}

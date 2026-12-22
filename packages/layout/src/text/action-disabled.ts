import type { ReaderValues } from '@protobase/schema'
import { distinctReasons, heldDisables, type ActionDisable } from '../action-disable'
import { parseCondition } from '../condition'
import { isReaderPath, readerConditionValues } from '../condition-reader'
import { itemRecord } from './list-records'

/**
 * Why an `Action` block's `disable` holds its action back, as its button shows: on `record`, the one around it; in a
 * list, `around`, while it leaves no record ready, or with `all` while any record is not. The text cannot tell where
 * the view's own `when` holds, so only the block's conditions count.
 */
export const disabledReasons = (given: ActionDisable[] | undefined, all: boolean, record: Record<string, unknown> | undefined, around: unknown[] | undefined, reader?: ReaderValues): string[] => {
  if (!given) return []
  // `@user` and `@session` read the reader's values, as the button reads them; without a reader, nothing says whether
  // such a condition holds, so it counts none
  const values = readerConditionValues(reader)
  const scope = (path: string) => values[path]
  const readsReader = (when: string) => {
    const parsed = parseCondition(when)
    return parsed.ok && parsed.paths.some(isReaderPath)
  }
  const disable = reader ? given : given.filter((entry) => !readsReader(entry.when))
  if (around === undefined) return distinctReasons(heldDisables(disable, record, scope))
  const held = around.map((item) => heldDisables(disable, itemRecord(item), scope))
  const waiting = held.filter((entry) => entry.length > 0)
  if (waiting.length === 0 || (!all && waiting.length < held.length)) return []
  return distinctReasons(waiting.flat())
}

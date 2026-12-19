import type { ReaderValues } from '@protobase/schema'
import { evaluateCondition, parseCondition } from './condition'
import { isReaderPath, readerConditionValues } from './condition-reader'

/**
 * Whether a condition that reads only what the session says of the reader, such as `@user.roles:"admin"`, holds for
 * `reader`; `undefined` for any other condition, which the page decides as it draws, or without a reader. It names no
 * record, count or time, so it holds the same wherever the page draws it.
 */
export const readerOnlyHolds = (when: string, reader: ReaderValues | undefined): boolean | undefined => {
  if (!reader || when.includes('{{')) return
  const condition = parseCondition(when)
  if (!condition.ok || condition.paths.length === 0 || !condition.paths.every(isReaderPath) || /\bnow\s*\(/.test(when)) return
  return evaluateCondition(condition, readerConditionValues(reader))
}

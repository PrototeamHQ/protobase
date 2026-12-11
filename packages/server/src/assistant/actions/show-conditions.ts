import { evaluateCondition, parseCondition } from '@protobase/layout'
import { fillFilter, templatePlaceholders } from '@protobase/schema/internal'

// Whether a `Show`, `Match` or `Switch` fallback draws, as the server can tell: `true` or `false`, or `undefined` while
// what its condition reads is not known, such as an answer not given yet, a related record or a count.

/** A path's value where the condition sits, or `undefined` when the walk does not know it. */
export type ConditionLookup = (path: string) => { value: unknown } | undefined

/** Whether `when` holds; a condition that does not parse never holds, as in the browser. */
export const conditionHolds = (when: string, lookup: ConditionLookup): boolean | undefined => {
  const slots = templatePlaceholders(when).map((path) => lookup(path))
  if (slots.some((slot) => slot === undefined)) return
  const condition = parseCondition(fillFilter(when, (path) => lookup(path)?.value))
  if (!condition.ok) return false
  const values: Record<string, unknown> = {}
  for (const path of condition.paths) {
    const found = lookup(path)
    // A dotted path the record does not hold as JSON follows a relation, which the walk does not read
    if (found === undefined || (found.value === undefined && path.includes('.'))) return
    values[path] = found.value
  }
  return evaluateCondition(condition, values)
}

/** Both hold: `false` when either does not, `undefined` when neither says no and one is not known. */
export const both = (a: boolean | undefined, b: boolean | undefined) => (a === false || b === false ? false : a === true && b === true ? true : undefined)

export const not = (a: boolean | undefined) => (a === undefined ? undefined : !a)

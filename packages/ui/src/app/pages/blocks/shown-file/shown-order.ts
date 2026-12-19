import { evaluateCondition, parseCondition } from '@protobase/layout'

type Row = Record<string, unknown>

// Whether `next` holds on a record; a condition that does not parse holds nowhere, as the server refuses it at startup
const holds = (next: string | undefined, row: Row | undefined) => {
  if (next === undefined || !row) return false
  const condition = parseCondition(next)
  return condition.ok && evaluateCondition(condition, row)
}

/** Whether `next` holds on `row`: the record is still to work through. */
export const isNext = (next: string | undefined, row: Row | undefined) => holds(next, row)

/** The record a `ShownFile` shows: the one `item` names, else the first where `next` holds, else the first. */
export const shownIndex = (keys: readonly string[], rows: readonly Row[], item: string | undefined, next: string | undefined) => {
  const named = item === undefined ? -1 : keys.indexOf(item)
  if (named !== -1) return named
  const first = rows.findIndex((row) => holds(next, row))
  return first === -1 ? 0 : first
}

/** The record to move on to from `from`: the next one after it where `next` holds, wrapping, none when no other does. */
export const followingIndex = (rows: readonly Row[], from: number, next: string | undefined) => {
  for (let step = 1; step < rows.length; step += 1) {
    const index = (from + step) % rows.length
    if (holds(next, rows[index])) return index
  }
  return
}

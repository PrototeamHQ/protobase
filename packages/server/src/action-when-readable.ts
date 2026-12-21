import { parseCondition } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import type { Entry } from './registry'

/**
 * Whether the caller's `record` holds every stored field the action's `when` reads. One it lacks is a field they may not
 * read, where the condition would read nothing, so a negation on it would hold; `/meta` withholds such an action, and its
 * route runs none.
 */
export const whenReadable = (action: ActionModel, entry: Entry, record: Record<string, unknown>) => {
  if (action.when === undefined) return true
  const parsed = parseCondition(action.when)
  if (!parsed.ok) return false
  return parsed.paths.every((path) => {
    const field = path.split('.')[0]!
    return !Object.hasOwn(entry.model.fields, field) || Object.hasOwn(record, field)
  })
}

import { parseCondition } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import type { Entry } from './registry'

/**
 * Whether the caller's `record`, as they read it, holds every field the action's `when` reads: a stored field, a
 * lookup field or a reader field. One it lacks is a field they may not read, where the condition would read nothing,
 * so a negation on it would hold; `/meta` withholds such an action, and its route runs none.
 */
export const whenReadable = (action: ActionModel, entry: Entry, record: Record<string, unknown>) => {
  if (action.when === undefined) return true
  const parsed = parseCondition(action.when)
  if (!parsed.ok) return false
  const { fields, lookups = {}, readers = {} } = entry.model
  const named = (field: string) => Object.hasOwn(fields, field) || Object.hasOwn(lookups, field) || Object.hasOwn(readers, field)
  return parsed.paths.every((path) => {
    const field = path.split('.')[0]!
    return !named(field) || Object.hasOwn(record, field)
  })
}

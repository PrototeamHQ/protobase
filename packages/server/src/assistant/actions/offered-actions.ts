import type { RecordKeyInput, ToolRecord } from '../records'
import type { ToolContext } from '../tools'
import { actionEntry, recordActions, resourceActions } from './action-entries'

/** The actions of a resource the caller may run, for `describe_resource`; none without actions in the context. */
export const describedActions = async (context: ToolContext, resource: string) => {
  if (!context.actions) return {}
  const found = resourceActions(await context.actions.catalog(), resource)
  return found && found.actions.length > 0 ? { actions: found.actions.map(actionEntry) } : {}
}

/**
 * The actions a record offers the caller, for `get_record`: `read` is the record as it was read, which holds every field
 * unless `narrowed`, when the record is read again whole, as an action's condition reads any of its fields.
 */
export const offeredActions = async (context: ToolContext, resource: string, key: RecordKeyInput, read: ToolRecord, narrowed: boolean, showDeleted: boolean) => {
  if (!context.actions) return {}
  const catalog = await context.actions.catalog()
  const found = resourceActions(catalog, resource)
  if (!found || found.actions.length === 0) return {}
  const record = narrowed ? (await context.records.get(resource, key, { show_deleted: showDeleted })).record : read.record
  const offered = recordActions(found.actions, record, new Set(catalog.models.map((model) => model.name)))
  return offered.length > 0 ? { actions: offered } : {}
}

import { recordFields } from '../record-fields'
import type { RecordKeyInput } from '../records'
import type { ToolContext } from '../tools'
import { actionEntry, recordActions, resourceActions } from './action-entries'

/** The actions of a resource the caller may run, for `describe_resource`; none without actions in the context. */
export const describedActions = async (context: ToolContext, resource: string) => {
  if (!context.actions) return {}
  const found = resourceActions(await context.actions.catalog(), resource)
  return found && found.actions.length > 0 ? { actions: found.actions.map(actionEntry) } : {}
}

/**
 * The record `get_record` returns with the actions it offers the caller, from one read of the whole record, as an
 * action's condition reads any of its fields, then kept to `fields`; `undefined` without actions to offer, when the
 * record is read as asked.
 */
export const recordWithActions = async (context: ToolContext, resource: string, key: RecordKeyInput, fields: string[] | undefined, showDeleted: boolean) => {
  if (!context.actions) return
  const catalog = await context.actions.catalog()
  const found = resourceActions(catalog, resource)
  if (!found || found.actions.length === 0) return
  const read = await context.records.get(resource, key, { show_deleted: showDeleted })
  const offered = recordActions(found.actions, read.record, new Set(catalog.models.map((model) => model.name)), read.allowedActions)
  return { record: recordFields(found.model, read.record, fields), etag: read.etag, ...(offered.length > 0 && { actions: offered }) }
}

import { actionApplies, actionFor } from '@protobase/layout'
import type { ActionModel, ResourceModel, ViewModel } from '@protobase/schema'
import { notFound } from '../../problem'
import { recordBefore } from '../record-before'
import { keyOf, refused, resourceOf } from '../record-tool-args'
import type { RecordKeyInput, ToolRecord } from '../records'
import type { ToolContext } from '../tools'
import { resourceActions } from './action-entries'
import type { ActionCatalog, ToolActions } from './tool-actions'

/** An action the caller may run, the record it runs on as they read it now, and whether its condition holds there. */
export type ActionTarget = {
  resource: string
  key: RecordKeyInput
  action: ActionModel
  catalog: ActionCatalog
  model: ResourceModel
  view?: ViewModel
  read: ToolRecord
  actions: ToolActions
  /** Why the action does not apply to the record, as its button says; absent when it does. */
  refusal?: string
}

export const actionParameter = { type: 'string', description: "The action's name, as describe_resource or get_record lists it." }

const usage = 'Pass the resource, key and action as { "resource": "<name>", "key": "<key>", "action": "<name>" }.'

// Why a record does not offer the action: its condition does not hold, or, as its page leaves the button out, an update
// that would change nothing or a link with nowhere to go
const refusalOn = (action: ActionModel, record: Record<string, unknown>, catalog: ActionCatalog) => {
  const known = Object.fromEntries(catalog.models.map((model) => [model.name, true]))
  if (actionFor(action, record, known) && actionApplies(action, record)) return
  return action.reason ?? `${action.label} does not apply to this record`
}

/**
 * The action `args` name on the record they name, as the caller may run it now: the record read again, and refused
 * when it changed since `etag`. A resource, action or record they may not see is refused as not found.
 */
export const actionTarget = async (args: Record<string, unknown>, context: ToolContext, etag?: string): Promise<ActionTarget | string> => {
  const resource = resourceOf(args)
  const key = keyOf(args.key)
  const name = typeof args.action === 'string' && args.action ? args.action : undefined
  if (!resource || key === undefined || !name) return usage
  if (!context.actions) return refused(notFound('Actions run only over MCP'))
  const catalog = await context.actions.catalog()
  const found = resourceActions(catalog, resource)
  if (!found) return refused(notFound(`No resource ${resource} you may read; list_resources lists them.`))
  const action = found.actions.find((candidate) => candidate.name === name)
  if (!action) return refused(notFound(`No action ${name} you may run on ${resource}; describe_resource lists them.`))
  const read = await recordBefore(context, resource, key, etag)
  if (typeof read === 'string') return read
  if (!read) return refused(notFound(`No ${resource} record ${JSON.stringify(key)} you may read`))
  const refusal = refusalOn(action, read.record, catalog)
  return { resource, key, action, catalog, model: found.model, ...(found.view && { view: found.view }), read, actions: context.actions, ...(refusal !== undefined && { refusal }) }
}

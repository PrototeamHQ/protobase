import { actionApplies, actionFor } from '@protobase/layout'
import type { ActionModel, ResourceModel } from '@protobase/schema'
import type { ActionCatalog, ActionPermissions } from './tool-actions'

/**
 * What an action does: `update` sets fields, `create` makes a record of another resource from it, `delete` deletes the record, `link` goes to an address, `ai` has the model
 * write a field, `flow` asks its dialogs and calls API functions, and `browser` runs a handler of the app's in the
 * browser, which nothing runs over MCP.
 */
export type ActionKind = 'update' | 'create' | 'delete' | 'link' | 'ai' | 'flow' | 'browser'

// An open action is a link once the server starts (`withOpenLinks`)
export const actionKind = (action: ActionModel): ActionKind => (action.run?.kind === 'open' ? 'link' : (action.run?.kind ?? 'browser'))

/**
 * Whether the caller may run `action` on the resource at all, as its button is enabled: an update or an AI action needs
 * the update permission, the AI one a field they may write too, and a delete the delete permission. A flow whose
 * functions they may not call is already left out of their view.
 */
const permitted = (action: ActionModel, permissions: ActionPermissions | undefined, model: ResourceModel) => {
  const { run } = action
  if (run?.kind === 'update') return permissions?.update === true
  if (run?.kind === 'ai') return permissions?.update === true && model.fields[run.writes]?.readOnly === false
  if (run?.kind === 'delete') return permissions?.delete === true
  return true
}

/** The model, view and actions of a resource the caller may read, the actions they may run; `undefined` for any other. */
export const resourceActions = (catalog: ActionCatalog, resource: string) => {
  const model = catalog.models.find((candidate) => candidate.name === resource)
  if (!model) return
  const view = catalog.views.find((candidate) => candidate.resource === resource)
  const actions = (view?.actions ?? []).filter((action) => permitted(action, catalog.permissions[resource], model))
  return { model, view, actions }
}

/** An action as `describe_resource` lists it: its name, label and kind, its question, whether it is a danger, and its condition. */
export const actionEntry = (action: ActionModel) => ({
  name: action.name,
  label: action.label,
  kind: actionKind(action),
  ...(action.confirm !== undefined && { confirm: action.confirm }),
  ...(action.variant === 'danger' && { danger: true }),
  ...(action.when !== undefined && { when: action.when }),
})

/**
 * The actions `record` offers, as its page shows their buttons: one whose `when` does not hold is left out, or listed
 * with `disabled` and its reason; an update that would change nothing and a link with nowhere to go are left out.
 */
export const recordActions = (actions: readonly ActionModel[], record: Record<string, unknown>, resources: ReadonlySet<string>) => {
  const known = Object.fromEntries([...resources].map((name) => [name, true]))
  return actions.flatMap((action) => {
    const shown = actionFor(action, record, known)
    if (!shown) return []
    const entry = { name: shown.name, label: shown.label, kind: actionKind(shown), ...(shown.variant === 'danger' && { danger: true }) }
    return actionApplies(shown, record) ? [entry] : [{ ...entry, disabled: shown.reason ?? 'It does not apply to this record' }]
  })
}

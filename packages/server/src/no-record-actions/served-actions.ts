import { callableButtons, flowStepProblems, pruneDialog, readerOnlyHolds, walkTree, type CallerAccess, type DialogModel, type LayoutNode } from '@protobase/layout'
import type { ActionModel, AppAddress, ResourceModel } from '@protobase/schema'
import { addressErrors, templatePlaceholders } from '@protobase/schema/internal'
import { callsBeforeDialog, openedDialogNames } from './action-checks'

// Actions on no record as one caller gets them in `/meta`: the shell's and a page's. A `when` that reads the session
// alone is decided here, so the page gets only the actions it draws; one that reads a function read's answer or the
// item an action is placed in goes to the page, which decides it as it draws.

// Whether the caller may run every call of the action, and gets every dialog it opens; a link calls nothing
const runnable = (action: ActionModel, access: CallerAccess, dialogs: readonly DialogModel[], items: boolean, root: ResourceModel | undefined) =>
  action.run?.kind !== 'flow' || flowStepProblems(action.run.steps, undefined, dialogs, (name) => access.functions?.(name) ?? false, { items, ...(root && { root }) }).length === 0

// Whether every place the action leads, a link's address and a flow's go steps, is one the caller may see, a page among
// them one their roles give them; what its slots fill in is known only as it runs, so the address is checked without
// them. A link's web address names the fields it fills, which the caller must read of the record page it sits on
const leadsToSeen = (action: ActionModel, access: CallerAccess, root: ResourceModel | undefined) => {
  const seen = (to: AppAddress) => addressErrors(to, { models: access.models, ...(access.pages && { pages: access.pages }), ...(access.createPages && { createPages: access.createPages }), placeholderError: () => undefined }).length === 0
  if (action.run?.kind === 'link' && 'href' in action.run) return templatePlaceholders(action.run.href).every((slot) => !slot.startsWith('@root.') || (root !== undefined && Object.hasOwn(root.fields, slot.split('.')[1]!)))
  if (action.run?.kind === 'link') return seen(action.run.to)
  if (action.run?.kind !== 'flow') return true
  return action.run.steps.every((step) => !('go' in step) || typeof step.go === 'string' || seen(step.go))
}

// The action with only the buttons of its dialogs the caller may use
const withButtons = (action: ActionModel, access: CallerAccess): ActionModel =>
  action.run?.kind === 'flow' ? { ...action, run: { ...action.run, steps: callableButtons(action.run.steps, (name) => access.functions?.(name) ?? false) } } : action

const shown = (declared: ActionModel, access: CallerAccess, dialogs: readonly DialogModel[], items: boolean, root: ResourceModel | undefined): ActionModel[] => {
  const action = withButtons(declared, access)
  const decided = action.when === undefined ? true : readerOnlyHolds(action.when, access.reader)
  if (decided === false || !leadsToSeen(action, access, root) || !runnable(action, access, dialogs, items, root)) return []
  if (decided === undefined) return [action]
  const { when: _, otherwise: __, reason: ___, ...served } = action
  return [served]
}

/**
 * The actions `access`'s caller may use, and the dialogs they open on no record, of `dialogs`, as the caller may see
 * them, each reading what the calls before it answered; `items` for actions that may read the item they sit in.
 */
export const servedNoRecordActions = (actions: readonly ActionModel[], access: CallerAccess, dialogs: readonly DialogModel[], items: boolean, root?: ResourceModel) => {
  const opened = openedDialogNames(actions)
  const served = dialogs.filter((dialog) => opened.has(dialog.name)).flatMap((dialog) => pruneDialog(dialog, undefined, access, callsBeforeDialog(actions, dialog.name), items) ?? [])
  const kept = actions.flatMap((action) => shown(action, access, served, items, root))
  const used = openedDialogNames(kept)
  return { actions: kept, dialogs: served.filter((dialog) => used.has(dialog.name)) }
}

/** The names of the actions on no record a tree's `Action` blocks place, such as a page's own. */
export const placedActionNames = (tree: LayoutNode) => {
  const names = new Set<string>()
  walkTree(tree, (node) => {
    if (!node.custom && node.type === 'Action' && node.props.resource === undefined && typeof node.props.name === 'string') names.add(node.props.name)
  })
  return names
}

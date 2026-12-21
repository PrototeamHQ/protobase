import { callableButtons, flowStepProblems, pruneDialog, readerOnlyHolds, type CallerAccess, type DialogModel } from '@protobase/layout'
import type { ActionModel, ResourceModel } from '@protobase/schema'
import { callsBeforeDialog, openedDialogNames } from './action-checks'

// Actions on no record as one caller gets them in `/meta`: the shell's and a page's. A `when` that reads the session
// alone is decided here, so the page gets only the actions it draws; one that reads a function read's answer or the
// item an action is placed in goes to the page, which decides it as it draws.

// Whether the caller may run every call of the action, and gets every dialog it opens; a link calls nothing
const runnable = (action: ActionModel, access: CallerAccess, dialogs: readonly DialogModel[], items: boolean, root: ResourceModel | undefined) =>
  action.run?.kind !== 'flow' || flowStepProblems(action.run.steps, undefined, dialogs, (name) => access.functions?.(name) ?? false, { items, ...(root && { root }) }).length === 0

// The action with only the buttons of its dialogs the caller may use
const withButtons = (action: ActionModel, access: CallerAccess): ActionModel =>
  action.run?.kind === 'flow' ? { ...action, run: { ...action.run, steps: callableButtons(action.run.steps, (name) => access.functions?.(name) ?? false) } } : action

const shown = (declared: ActionModel, access: CallerAccess, dialogs: readonly DialogModel[], items: boolean, root: ResourceModel | undefined): ActionModel[] => {
  const action = withButtons(declared, access)
  const decided = action.when === undefined ? true : readerOnlyHolds(action.when, access.reader)
  if (decided === false || !runnable(action, access, dialogs, items, root)) return []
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

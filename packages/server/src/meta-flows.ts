import { pruneDialog, type CallerAccess, type DialogModel } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { flowStepProblems } from './check-flows'

/**
 * The view without the flows its caller cannot run: one whose dialog the caller does not get on this resource, whose
 * call names a function they may not call, or whose call body reads an input or function read their dialog was served
 * without. The API refuses the call anyway; the button is left out so it never fails.
 */
export const withServedFlows = (view: ViewModel, model: ResourceModel | undefined, dialogs: readonly DialogModel[], functions: (name: string) => boolean): ViewModel => {
  const own = dialogs.filter((dialog) => dialog.resource === view.resource)
  const runs = view.actions.filter(({ run }) => run?.kind !== 'flow' || (model !== undefined && flowStepProblems(run.steps, model, own, functions).length === 0))
  return runs.length === view.actions.length ? view : { ...view, actions: runs }
}

/**
 * The dialogs the caller's flows open, once per resource of `views` whose flows open each, pruned as the pages are with
 * the caller's own permissions and actions. An `Action` in a dialog may run any of the caller's actions on its record but
 * a flow, since a dialog opens no other dialog.
 */
export const servedDialogs = (dialogs: ReadonlyArray<{ dialog: DialogModel; resources: readonly string[] }>, views: readonly ViewModel[], access: Omit<CallerAccess, 'actions'>) => {
  const actions = (resource: string) => new Set(views.find((view) => view.resource === resource)?.actions.flatMap((action) => (action.run?.kind === 'flow' ? [] : [action.name])) ?? [])
  return dialogs.flatMap(({ dialog, resources }) => resources.flatMap((resource) => (views.some((view) => view.resource === resource) ? (pruneDialog(dialog, resource, { ...access, actions }) ?? []) : [])))
}

/** The dialogs a flow of `views` opens on the dialog's resource, so none goes out whose flows were all left out. */
export const openedDialogs = (dialogs: readonly DialogModel[], views: readonly ViewModel[]) =>
  dialogs.filter((dialog) => views.some((view) => view.resource === dialog.resource && view.actions.some(({ run }) => run?.kind === 'flow' && run.steps.some((step) => 'dialog' in step && step.dialog === dialog.name))))

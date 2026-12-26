import { callableButtons, flowStepProblems, pruneDialog, type CallerAccess, type DialogModel } from '@protobase/layout'
import type { FlowStep, ResourceModel, ViewModel } from '@protobase/schema'
import { wholePlaceholder } from '@protobase/schema/internal'
import type { Deps } from './deps'

// Its fields' change rules without those whose `then` calls a function the caller may not call
const servedChangeRules = (view: ViewModel, model: ResourceModel | undefined, own: readonly DialogModel[], functions: (name: string) => boolean): ViewModel => {
  const runs = (then: readonly FlowStep[] | undefined) => then === undefined || (model !== undefined && flowStepProblems(then, model, own, functions).length === 0)
  if (Object.values(view.fields).every((hints) => (hints.onChange ?? []).every((rule) => runs(rule.then)))) return view
  const fields = Object.fromEntries(
    Object.entries(view.fields).map(([name, { onChange, ...hints }]) => {
      const kept = (onChange ?? []).filter((rule) => runs(rule.then))
      return [name, { ...hints, ...(kept.length > 0 && { onChange: kept }) }]
    }),
  )
  return { ...view, fields }
}

// Only a complete mapping of the displayed key can be decided up front. Other bodies need the
// validated target at invocation, as do calls that may be skipped.
const namesRecord = (value: unknown, key: readonly string[]) => {
  const parts = key.length === 1 ? [value] : value
  return Array.isArray(parts) && parts.length === key.length && key.every((field, i) => {
    const slot = typeof parts[i] === 'string' && wholePlaceholder(parts[i])
    return slot === field || slot === '@root.' + field
  })
}

/**
 * The view without the flows its caller cannot run: one whose dialog the caller does not get on this resource, whose
 * call names a function they may not call, or whose call body reads an input or function read their dialog was served
 * without; its dialogs without the buttons whose functions they may not call; and its change rules without those whose
 * `then` they cannot run. A target known only when a call runs is checked then.
 */
export const withServedFlows = (whole: ViewModel, model: ResourceModel | undefined, dialogs: readonly DialogModel[], functions: (name: string) => boolean, targets?: Deps['targets']): ViewModel => {
  const own = dialogs.filter((dialog) => dialog.resource === whole.resource)
  const view = servedChangeRules(whole, model, own, functions)
  const served = view.actions.flatMap((action) => {
    const { run } = action
    if (run?.kind !== 'flow') return [action]
    const steps = callableButtons(run.steps, functions)
    if (model === undefined || flowStepProblems(steps, model, own, functions).length > 0) return []
    const required = targets && steps.flatMap((step) => {
      if (!('call' in step) || step.when !== undefined) return []
      const target = targets.get(step.call)
      return target && target.name === whole.resource && namesRecord(step.body?.[target.target], model.primaryKey) ? [target.action] : []
    })
    if (required?.length) return [{ ...action, run: { ...run, steps }, requiresActions: required }]
    return [steps.every((step, index) => step === run.steps[index]) ? action : { ...action, run: { ...run, steps } }]
  })
  return served.length === view.actions.length && served.every((action, index) => action === view.actions[index]) ? view : { ...view, actions: served }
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

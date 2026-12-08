import type { DialogModel } from '@protobase/layout'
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

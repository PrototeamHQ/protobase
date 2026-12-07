import type { DialogModel } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'

/**
 * The view without the flows its caller cannot run: one whose dialog the caller does not get on this resource, or
 * whose call names a function they may not call. The API refuses the call anyway; the button is left out so it never fails.
 */
export const withServedFlows = (view: ViewModel, dialogs: readonly DialogModel[], functions: (name: string) => boolean): ViewModel => {
  const runs = view.actions.filter(({ run }) => {
    if (run?.kind !== 'flow') return true
    return run.steps.every((step) => ('dialog' in step ? dialogs.some((dialog) => dialog.name === step.dialog && dialog.resource === view.resource) : functions(step.call)))
  })
  return runs.length === view.actions.length ? view : { ...view, actions: runs }
}

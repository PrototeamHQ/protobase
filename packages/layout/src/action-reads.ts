import type { ActionModel } from '@protobase/schema'
import type { ActionReads } from './check-action-paths'
import type { DialogModel } from './dialog'
import { formNames } from './form-inputs'

/** What `actions`, those of one name on a resource's views, ask in their dialogs and answer in their calls, which their `Action` block reads. */
export const actionReads = (actions: readonly ActionModel[], dialogs: readonly DialogModel[]): ActionReads => {
  const steps = actions.flatMap(({ run }) => (run?.kind === 'flow' ? run.steps : []))
  const asked = steps.flatMap((step) => ('dialog' in step ? dialogs.filter((dialog) => dialog.name === step.dialog) : [])).map(({ tree }) => formNames(tree))
  return {
    inputs: new Set([...actions.flatMap(({ inputs }) => (inputs ?? []).map(({ name }) => name)), ...asked.flatMap(({ inputs }) => inputs)]),
    data: new Set([...steps.flatMap((step) => ('call' in step && step.name !== undefined ? [step.name] : [])), ...asked.flatMap(({ data }) => data)]),
  }
}

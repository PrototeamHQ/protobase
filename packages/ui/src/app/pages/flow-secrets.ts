import { secretInputNames, type DialogModel, type LayoutNode } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import type { FlowAnswers } from '../dialogs/flow-steps'

/** The secret answers a flow's dialogs were given so far, those not empty, which a failure that repeats one masks. */
export const flowSecrets = (action: ActionModel, answers: FlowAnswers, dialogs: readonly DialogModel[]) => {
  if (action.run?.kind !== 'flow') return []
  const names = action.run.steps.flatMap((step) => {
    if (!('dialog' in step)) return []
    const tree = dialogs.find((dialog) => dialog.name === step.dialog)?.tree
    return tree ? secretInputNames(tree as LayoutNode) : []
  })
  return names.flatMap((name) => {
    const value = answers.form[name]
    return typeof value === 'string' && value !== '' ? [value] : []
  })
}

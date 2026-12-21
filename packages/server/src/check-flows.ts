import { flowStepProblems, type DialogModel } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'

// A flow action's steps name dialogs the app exports and functions it has, and a call's body reads what the record,
// the dialogs before it and their function reads hold (see `flowStepProblems`).

type FlowInput = { models: Record<string, ResourceModel>; dialogs: readonly DialogModel[]; functions: ReadonlySet<string> }

/**
 * Throws one error listing every flow step that names a dialog or function the app does not have, or a body slot
 * that reads what is not there; returns which resources open each dialog, whose records the dialog is checked in.
 */
export const checkFlows = (views: readonly ViewModel[], input: FlowInput): Map<string, string[]> => {
  const problems = views.flatMap((view) => {
    const model = input.models[view.resource]
    if (!model) return []
    return view.actions.flatMap(({ name, run }) => {
      if (run?.kind !== 'flow') return []
      return flowStepProblems(run.steps, model, input.dialogs, (called) => input.functions.has(called)).map((error) => `View "${view.resource}": action "${name}": ${error}`)
    })
  })
  if (problems.length > 0) throw new Error(`The flows do not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return dialogOpeners(views.filter((view) => input.models[view.resource]))
}

/** Which resources open each dialog: those whose views have a flow action with a step that opens it. */
export const dialogOpeners = (views: readonly ViewModel[]): Map<string, string[]> => {
  const openers = new Map<string, string[]>()
  for (const view of views) {
    for (const { run } of view.actions) {
      if (run?.kind !== 'flow') continue
      for (const step of run.steps) {
        if (!('dialog' in step)) continue
        const resources = openers.get(step.dialog) ?? []
        if (!resources.includes(view.resource)) openers.set(step.dialog, [...resources, view.resource])
      }
    }
  }
  return openers
}

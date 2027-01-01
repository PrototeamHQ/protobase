import { flowPickProblems, flowStepProblems, type DialogModel, type PicksOf } from '@protobase/layout'
import type { FlowStep, ResourceModel, ViewModel } from '@protobase/schema'
import { addressErrors } from '@protobase/schema/internal'
import { switchStepProblems } from './switch-steps'

// A flow action's steps name dialogs the app exports and functions it has, a call's body reads what the record, the
// dialogs before it and their function reads hold (see `flowStepProblems`), and a go step's address is one the app has.

type FlowInput = { models: Record<string, ResourceModel>; dialogs: readonly DialogModel[]; functions: ReadonlySet<string>; pages: ReadonlySet<string>; createPages: ReadonlySet<string>; organizations?: boolean; picks?: PicksOf }

// The address's slots are checked with the flow's steps, which know what the dialogs and calls before it answer
export const goErrors = (steps: readonly FlowStep[], input: Pick<FlowInput, 'models' | 'pages' | 'createPages'>) =>
  steps.flatMap((step, index) => ('go' in step && typeof step.go === 'object' ? addressErrors(step.go, { models: input.models, pages: input.pages, createPages: input.createPages, placeholderError: () => undefined }).map((error) => `step ${index + 1}: go: ${error}`) : []))

/**
 * Throws one error listing every flow step that names a dialog or function the app does not have, a body slot that
 * reads what is not there, or a go address the app does not have; returns which resources open each dialog, whose records the dialog is checked in.
 */
export const checkFlows = (views: readonly ViewModel[], input: FlowInput): Map<string, string[]> => {
  const problems = views.flatMap((view) => {
    const model = input.models[view.resource]
    if (!model) return []
    return view.actions.flatMap(({ name, run }) => {
      if (run?.kind !== 'flow') return []
      return [...flowStepProblems(run.steps, model, input.dialogs, (called) => input.functions.has(called)), ...(input.picks ? flowPickProblems(run.steps, input.dialogs, input.picks) : []), ...goErrors(run.steps, input), ...switchStepProblems(run.steps, input.organizations ?? false)].map((error) => `View "${view.resource}": action "${name}": ${error}`)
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

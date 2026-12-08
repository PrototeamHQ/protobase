import { formNames, type DialogModel } from '@protobase/layout'
import type { FlowStep, ResourceModel, ViewModel } from '@protobase/schema'
import { bodyPaths, parseTemplatePath } from '@protobase/schema/internal'

// A flow action's steps name dialogs the app exports and functions it has, and a call's body reads what the record,
// the dialogs before it and their function reads hold.

type FlowInput = { models: Record<string, ResourceModel>; dialogs: readonly DialogModel[]; functions: ReadonlySet<string> }

const pathError = (path: string, model: ResourceModel, inputs: ReadonlySet<string>, data: ReadonlySet<string>) => {
  const parsed = parseTemplatePath(path)
  if (!parsed) return `"{{${path}}}" holds no path`
  if (parsed.kind === 'context') {
    if (parsed.explicit && parsed.up > 0) return `"{{${path}}}" goes up past the record the flow runs on`
    const [first] = parsed.names
    return first === undefined || Object.hasOwn(model.fields, first) ? undefined : `"{{${path}}}": "${first}" is no field of ${model.name}`
  }
  const [name] = parsed.names
  if (parsed.variable === 'root') return name === undefined || Object.hasOwn(model.fields, name) ? undefined : `"{{${path}}}": "${name}" is no field of ${model.name}`
  if (parsed.variable === 'form') {
    if (name === undefined || !inputs.has(name)) return `"{{${path}}}" names no input of the dialogs before it`
    return parsed.names.length > 1 ? `"{{${path}}}" reads into the input "${name}", whose value is no record` : undefined
  }
  if (parsed.variable === 'data') return name !== undefined && data.has(name) ? undefined : `"{{${path}}}" names no <FunctionData> of the dialogs before it`
  return `"{{${path}}}" reads @${parsed.variable}, which a flow does not have`
}

/**
 * Why a flow's steps cannot run on a record of `model`: a dialog that is not in `dialogs`, a function `called` refuses,
 * or a body slot that reads what is not there, the inputs and reads of the dialogs before it included.
 */
export const flowStepProblems = (steps: readonly FlowStep[], model: ResourceModel, dialogs: readonly DialogModel[], called: (name: string) => boolean) => {
  const inputs = new Set<string>()
  const data = new Set<string>()
  return steps.flatMap((step, index) => {
    const at = `step ${index + 1}`
    if ('dialog' in step) {
      const found = dialogs.find((dialog) => dialog.name === step.dialog)
      if (!found) return [`${at}: no dialog "${step.dialog}"; export dialog('${step.dialog}', <Dialog>...</Dialog>) from config/index.ts`]
      const names = formNames(found.tree)
      for (const name of names.inputs) inputs.add(name)
      for (const name of names.data) data.add(name)
      return []
    }
    const missing = called(step.call) ? [] : [`${at}: no function "${step.call}"; add functions/${step.call}.ts`]
    return [...missing, ...bodyPaths(step.body).flatMap((path) => pathError(path, model, inputs, data) ?? []).map((error) => `${at}: ${error}`)]
  })
}

/**
 * Throws one error listing every flow step that names a dialog or function the app does not have, or a body slot
 * that reads what is not there; returns which resources open each dialog, whose records the dialog is checked in.
 */
export const checkFlows = (views: readonly ViewModel[], input: FlowInput): Map<string, string[]> => {
  const openers = new Map<string, string[]>()
  const problems = views.flatMap((view) => {
    const model = input.models[view.resource]
    if (!model) return []
    return view.actions.flatMap(({ name, run }) => {
      if (run?.kind !== 'flow') return []
      for (const step of run.steps) {
        if (!('dialog' in step)) continue
        const resources = openers.get(step.dialog) ?? []
        if (!resources.includes(view.resource)) openers.set(step.dialog, [...resources, view.resource])
      }
      return flowStepProblems(run.steps, model, input.dialogs, (called) => input.functions.has(called)).map((error) => `View "${view.resource}": action "${name}": ${error}`)
    })
  })
  if (problems.length > 0) throw new Error(`The flows do not match the app:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  return openers
}

import { parseCondition } from './condition'
import { isReaderPath, scopeComparisonProblems } from './condition-reader'
import type { FlowStep, ResourceModel } from '@protobase/schema'
import { bodyPaths, parseTemplatePath, stepPaths } from '@protobase/schema/internal'
import type { DialogModel } from './dialog'
import { formNames, secretInputNames } from './form-inputs'

// A call's body, and where a go step sends, read what the record, the dialogs before it, their function reads and the
// named calls before it hold.

// A flow on no record, such as the shell's, reads no field; one on the item it is placed in, a page's, reads any of its keys
const fieldError = (path: string, name: string | undefined, model: ResourceModel | undefined, items: boolean) => {
  if (name === undefined || (!model && items)) return
  if (!model) return `"{{${path}}}" reads a record's field, but the flow runs on no record`
  return Object.hasOwn(model.fields, name) ? undefined : `"{{${path}}}": "${name}" is no field of ${model.name}`
}

const pathError = (path: string, model: ResourceModel | undefined, inputs: ReadonlySet<string>, data: ReadonlySet<string>, spent: ReadonlySet<string>, items = false, root = model) => {
  if (isReaderPath(path)) return `"{{${path}}}" reads what the session says of the reader, which a flow does not have`
  const parsed = parseTemplatePath(path)
  if (!parsed) return `"{{${path}}}" holds no path`
  if (parsed.kind === 'context') {
    if (parsed.explicit && parsed.up > 0) return `"{{${path}}}" goes up past the record the flow runs on`
    return fieldError(path, parsed.names[0], model, items)
  }
  const [name] = parsed.names
  // `@root` reads the page's own record: the flow's, or the record page around a block tree's action placed on a row
  if (parsed.variable === 'root') return fieldError(path, name, root, false)
  if (parsed.variable === 'form') {
    if (name !== undefined && spent.has(name)) return `"{{${path}}}" reads the secret input "${name}", whose value only the calls of its own dialog's button get`
    if (name === undefined || !inputs.has(name)) return `"{{${path}}}" names no input of the dialogs before it`
    return parsed.names.length > 1 ? `"{{${path}}}" reads into the input "${name}", whose value is no record` : undefined
  }
  if (parsed.variable === 'data') return name !== undefined && data.has(name) ? undefined : `"{{${path}}}" names no <FunctionData> of the dialogs before it nor a named call before it`
  // A flow may also run on the server, over MCP, which knows no reader's time zone: a dialog's input holds the moment
  if (parsed.variable === 'now' || parsed.variable === 'local') return `"{{${path}}}" is a moment in the reader's time zone, which a flow run over MCP does not know; give a dialog's input it as its defaultValue and send {{@form.<input>}}`
  return `"{{${path}}}" reads @${parsed.variable}, which a flow does not have`
}

/**
 * The flow's steps with only the buttons of its dialogs whose functions `called` allows: a button the caller may not
 * use is left out, and the flow keeps its own button.
 */
export const callableButtons = (steps: readonly FlowStep[], called: (name: string) => boolean): FlowStep[] =>
  steps.map((step) => {
    if (!('dialog' in step) || step.buttons === undefined) return step
    const buttons = step.buttons.filter((button) => button.calls.every((call) => called(call.call)))
    if (buttons.length === step.buttons.length) return step
    // Everything else of the step stays, its condition included
    const { buttons: _, ...rest } = step
    return { ...rest, ...(buttons.length > 0 && { buttons }) }
  })

/**
 * Why a flow's steps cannot run on a record of `model`, or on no record without one, or with `items` on the item it is
 * placed in, whose keys go unchecked: a dialog that is not in `dialogs`, a function `called` refuses, its dialogs' buttons' included,
 * a call named as a function read of its dialogs is, or a slot that reads what is not there, the inputs and reads of the
 * dialogs before it and the answers of the named calls before it included. `root` is the model `@root` reads, the
 * record page's around a block tree's action, `model` by default.
 */
export const flowStepProblems = (steps: readonly FlowStep[], model: ResourceModel | undefined, dialogs: readonly DialogModel[], called: (name: string) => boolean, { items = false, root = model }: { items?: boolean; root?: ResourceModel } = {}) => {
  const inputs = new Set<string>()
  const data = new Set<string>()
  const reads = new Set<string>()
  // The secret inputs of the last dialog, which its button's calls read, and those of the dialogs before, which nothing reads
  let secrets: string[] = []
  const spent = new Set<string>()
  // The dialogs of the steps before, which a dialog's `backTo` names one of
  const before = new Set<string>()
  for (const step of steps) {
    const found = 'dialog' in step ? dialogs.find((dialog) => dialog.name === step.dialog) : undefined
    for (const name of found ? formNames(found.tree).data : []) reads.add(name)
  }
  // A step's condition reads what came before it: the record, the inputs of the dialogs before and the named calls' answers
  const whenErrors = (when: string | undefined) => {
    if (when === undefined) return []
    const parsed = parseCondition(when)
    if (!parsed.ok) return [`"when" is not a valid condition: ${parsed.message}`]
    const reads = (path: string) => pathError(path, model, inputs, data, spent, items, root) === undefined
    const compared = scopeComparisonProblems(parsed.ast, reads, reads)
    return [...compared.problems, ...parsed.paths.filter((path) => !compared.named.has(path)).flatMap((path) => pathError(path, model, inputs, data, spent, items, root) ?? []).map((error) => `"when": ${error}`)]
  }
  return steps.flatMap((step, index) => {
    const at = `step ${index + 1}`
    if ('dialog' in step) {
      const found = dialogs.find((dialog) => dialog.name === step.dialog)
      if (!found) return [`${at}: no dialog "${step.dialog}"; export dialog('${step.dialog}', <Dialog>...</Dialog>) from config/index.ts`]
      const condition = whenErrors(step.when).map((error) => `${at}: ${error}`)
      if (condition.length > 0) return condition
      const backTo = found.tree.props.backTo
      const back = typeof backTo !== 'string' ? [] : found.tree.props.back === undefined ? [`${at}: dialog "${step.dialog}" has backTo but no back, the button's words that go back`] : before.has(backTo) ? [] : [`${at}: dialog "${step.dialog}" goes back to "${backTo}", which is no dialog of a step before it in this flow`]
      before.add(step.dialog)
      if (back.length > 0) return back
      const names = formNames(found.tree)
      for (const name of secrets) spent.add(name)
      secrets = secretInputNames(found.tree)
      for (const name of names.inputs) inputs.add(name)
      for (const name of names.data) data.add(name)
      // Its buttons are its own, as its button is: their calls read its inputs, its secret ones included
      return (step.buttons ?? []).flatMap((button) =>
        button.calls.flatMap((call) => [
          ...(called(call.call) ? [] : [`${at}: button "${button.label}": no function "${call.call}"; add functions/${call.call}.ts`]),
          ...bodyPaths(call.body).flatMap((path) => pathError(path, model, inputs, data, spent, items, root) ?? []).map((error) => `${at}: button "${button.label}": ${error}`),
        ]),
      )
    }
    if ('go' in step || 'switchOrganization' in step) for (const name of secrets) spent.add(name)
    const slots = stepPaths(step).flatMap((path) => pathError(path, model, inputs, data, spent, items, root) ?? []).map((error) => `${at}: ${error}`)
    if ('go' in step || 'switchOrganization' in step) return slots
    const missing = [...(called(step.call) ? [] : [`${at}: no function "${step.call}"; add functions/${step.call}.ts`]), ...whenErrors(step.when).map((error) => `${at}: ${error}`)]
    const clash = step.name !== undefined && reads.has(step.name) ? [`${at}: the call is named "${step.name}", as a <FunctionData> of the flow's dialogs is; name it otherwise`] : []
    if (step.name !== undefined) data.add(step.name)
    return [...missing, ...clash, ...slots]
  })
}

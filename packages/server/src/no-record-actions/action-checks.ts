import { dialogFindings, flowPickProblems, flowStepProblems, isReaderPath, parseCondition, scopeComparisonProblems, type DialogModel, type PageCheckInput } from '@protobase/layout'
import type { ActionModel, ActionRun, FlowStep, ResourceModel } from '@protobase/schema'
import { addressErrors, addressPlaceholders, templatePlaceholders } from '@protobase/schema/internal'
import { switchStepProblems } from '../switch-steps'

// The actions of the shell and of a composed page run on no record: links, and flows of dialogs, calls and a go step.
// A page's may run on the item they are placed in, such as a row of a function's answer, whose keys their slots and
// `when` read unchecked, as no model describes them.

export type NoRecordCheck = PageCheckInput & { pages: ReadonlySet<string>; functions: ReadonlySet<string>; dialogs: readonly DialogModel[]; organizations?: boolean }

/**
 * What the actions are: `what` names them in problems; `items` lets them read the item they are placed in; `root` is
 * the record page a block tree's actions sit on, whose fields `{{@root.<field>}}` reads.
 */
export type NoRecordKind = { what: string; items: boolean; root?: ResourceModel }

// Whether a condition's path reads one of the function reads around the actions, `@data.<name>.<key>`
const readsData = (path: string, data: ReadonlySet<string>) => {
  const [prefix, name, ...keys] = path.split('.')
  return prefix === '@data' && name !== undefined && data.has(name) && keys.length > 0
}

// A condition on what the session says, `@user.*` and `@session.*`, what the reads around answered, `@data.*`, and for
// a page's action the item it is placed in
const whenProblems = (when: string | undefined, data: ReadonlySet<string>, kind: NoRecordKind) => {
  if (when === undefined) return []
  const parsed = parseCondition(when)
  if (!parsed.ok) return [`"when" is not a valid condition: ${parsed.message}`]
  const compared = scopeComparisonProblems(parsed.ast, () => kind.items, (path) => isReaderPath(path) || readsData(path, data))
  if (compared.problems.length > 0) return compared.problems
  const other = parsed.paths.filter((path) => !isReaderPath(path) && !readsData(path, data) && !(kind.items && !path.startsWith('@')))
  if (other.length > 0 || /\bnow\s*\(/.test(when) || when.includes('{{')) {
    return [`"when" names ${other.length > 0 ? other.map((path) => `"${path}"`).join(', ') : 'the time or a slot'}, but ${kind.what} is on no record: its condition reads only @user.*, @session.*, reads as @data.<name>.<key>${kind.items ? ' and the item it is placed in' : ''}`]
  }
  return []
}

const flowProblems = (steps: readonly FlowStep[], input: NoRecordCheck, kind: NoRecordKind) => {
  const problems = [...flowStepProblems(steps, undefined, input.dialogs, (name) => input.functions.has(name), { items: kind.items, ...(kind.root && { root: kind.root }) }), ...(input.picks ? flowPickProblems(steps, input.dialogs, input.picks) : []), ...switchStepProblems(steps, input.organizations ?? false)]
  steps.forEach((step, index) => {
    if ('go' in step && typeof step.go === 'object') problems.push(...addressErrors(step.go, { models: input.models, pages: input.pages, ...(input.createPages && { createPages: input.createPages }), placeholderError: () => undefined }).map((error) => `step ${index + 1}: go: ${error}`))
  })
  return problems
}

/** The slots a link fills, in its address in the app or its web address. */
export const linkSlots = (run: Extract<ActionRun, { kind: 'link' }>) => ('to' in run ? addressPlaceholders(run.to) : templatePlaceholders(run.href))

/** Everything one action names that the app does not have, or reads that is not around it. */
export const noRecordActionProblems = (action: ActionModel, input: NoRecordCheck, data: ReadonlySet<string>, kind: NoRecordKind): string[] => {
  const { run } = action
  const own = whenProblems(action.when, data, kind)
  if (action.inputs || action.confirm) own.push(`${kind.what} asks nothing first: it has no inputs and no confirm; ask in a dialog step`)
  if (action.otherwise === 'disable') own.push(`${kind.what} whose "when" fails is left out, so it is never shown disabled: drop "otherwise" and "reason"`)
  if (run?.kind === 'link') {
    const slots = linkSlots(run)
    if (slots.length > 0 && !kind.items) own.push(`its link fills ${slots.map((slot) => `{{${slot}}}`).join(', ')}, but ${kind.what} is on no record`)
    if ('to' in run) own.push(...addressErrors(run.to, { models: input.models, pages: input.pages, ...(input.createPages && { createPages: input.createPages }), placeholderError: () => undefined }))
    // On a record page a link fills the page's record's fields
    for (const slot of slots) {
      const name = slot.startsWith('@root.') ? slot.split('.')[1]! : undefined
      if (name !== undefined && !(kind.root && (Object.hasOwn(kind.root.fields, name) || Object.hasOwn(kind.root.lookups ?? {}, name)))) own.push(`its link fills {{${slot}}}, which is no field of ${kind.root?.name ?? 'the record page it sits on'}`)
    }
    return own
  }
  if (run?.kind === 'flow') return [...own, ...flowProblems(run.steps, input, kind)]
  return [...own, `${kind.what} is a link or a flow (a.link, a.flow)`]
}

const flowSteps = (action: ActionModel) => (action.run?.kind === 'flow' ? action.run.steps : [])

/** The dialogs the actions' flows open, by name. */
export const openedDialogNames = (actions: readonly ActionModel[]): Set<string> => new Set(actions.flatMap((action) => flowSteps(action).flatMap((step) => ('dialog' in step ? [step.dialog] : []))))

/**
 * The answers of named calls every flow of `actions` that opens `dialog` has before it, which the dialog may show, such
 * as a key a call made that is shown once: those of each flow alike, so the dialog reads only what every one gives it.
 */
export const callsBeforeDialog = (actions: readonly ActionModel[], dialog: string): string[] => {
  const each = actions.flatMap((action) => {
    const steps = flowSteps(action)
    const at = steps.findIndex((step) => 'dialog' in step && step.dialog === dialog)
    return at === -1 ? [] : [steps.slice(0, at).flatMap((step) => ('call' in step && step.name !== undefined ? [step.name] : []))]
  })
  const [first = [], ...others] = each
  return first.filter((name) => others.every((names) => names.includes(name)))
}

/** The problems and warnings of the dialogs `actions` open on no record, each with what the calls before it answered. */
export const noRecordDialogFindings = (actions: readonly ActionModel[], input: NoRecordCheck, label: string, items = false) => {
  const problems: string[] = []
  const warnings: string[] = []
  const opened = openedDialogNames(actions)
  for (const dialog of input.dialogs.filter((entry) => opened.has(entry.name))) {
    // With `items`, the actions may sit in a row of a function read's answer, which their dialogs then read, unchecked
    const found = dialogFindings(dialog, undefined, input, callsBeforeDialog(actions, dialog.name), items)
    problems.push(...found.problems.map((problem) => `dialog "${dialog.name}" of ${label}: ${problem}`))
    warnings.push(...found.warnings.map((warning) => `dialog "${dialog.name}" of ${label}: ${warning}`))
  }
  return { problems, warnings }
}

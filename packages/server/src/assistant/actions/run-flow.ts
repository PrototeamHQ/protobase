import { evaluateCondition, parseCondition, scopeValue, type ValueScope } from '@protobase/layout'
import type { FlowStep } from '@protobase/schema'
import { appPath } from '@protobase/schema'
import { fillAddressFrom, fillText, flowBody, goTarget, goText, type Locale, valueText } from '@protobase/schema/internal'
import type { WriteTexts } from '../write-prompts'
import { functionErrors, type InputError } from './answer-errors'
import type { ActionTarget } from './action-target'
import { flowApprovalFields } from './approval-answers'
import { settledDefaults, walkDialog, type DialogInput, type WalkedDialog } from './dialog-walk'
import { choiceIds, flowAnswerErrors } from './flow-answers'
import { describeFlow, flowParts, servedDialog } from './flow-walk'
import { messages } from '../../locale/messages'

const text = messages('assistant/action')

/** What a run is before it is approved: the answers it lists, or why it is refused; then what runs it once approved. */
export type PreparedRun = { errors: InputError[]; fields: Array<{ label: string; value: string }>; run: () => Promise<string> }

type CallStep = Extract<FlowStep, { call: string }> | Extract<FlowStep, { switchOrganization: string }>

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// The errors of a dialog's failed reads, under the inputs they name, as the dialog shows them
const readErrors = (walked: WalkedDialog, labels: ReadonlyMap<string, string>, texts: Parameters<typeof functionErrors>[2]) =>
  walked.failed.flatMap(({ answer }) => functionErrors(answer.errors.length > 0 ? answer.errors : [{ code: answer.slug, message: answer.message }], labels, texts))

const labelsOf = (inputs: readonly DialogInput[]) => new Map(inputs.map((input) => [input.name, input.label]))

// Whether a step's `when` holds on the record and what came before it: a bare name the record's, `@form` and `@data` as they are
const holdsOn = (when: string | undefined, scope: ValueScope) => {
  if (when === undefined) return true
  const parsed = parseCondition(when)
  return parsed.ok && evaluateCondition(parsed, Object.fromEntries(parsed.paths.map((path) => [path, scopeValue(scope, path.startsWith('@') ? path : `@root.${path}`)])))
}

/**
 * A flow on the record with `answers`, by input name, or for a flow that opens several dialogs by dialog name, as each
 * dialog keeps a form of its own. Before it is approved, the first dialog is walked with its answers and checked as it
 * checks them when no call comes before it, and the others are checked as far as can be told before their reads. Once
 * approved, it runs as the browser does: the calls before the first dialog, then each dialog walked with its own
 * answers, after the calls before it, and checked, then its calls, each body filled from the record and the answers and
 * reads of the dialogs so far and the answers of the named calls before it, and the go step that ends it names where it
 * goes, as a link does. The first refusal stops it: the problem a call answers, worded as the dialog words it
 * under the inputs it names, or the answers a later dialog refuses, with the calls that ran before it.
 */
export const prepareFlow = async (target: ActionTarget, answers: Record<string, unknown>, words: WriteTexts, locale: Locale): Promise<PreparedRun> => {
  const { action, resource, catalog, read, actions } = target
  if (action.run?.kind !== 'flow') throw new Error('Not a flow')
  const { lead, parts, go } = flowParts(action.run.steps)
  const call = (fn: string, query: Record<string, string>) => actions.call(fn, { method: 'GET', query })
  const several = parts.length > 1
  const answersOf = (dialog: string) => (several ? (isObject(answers[dialog]) ? answers[dialog] : {}) : answers)
  const formOf = (dialog: string) => ({ ...settledDefaults(servedDialog(catalog, dialog, resource).tree), ...answersOf(dialog) })
  const walk = (dialog: string) => walkDialog(servedDialog(catalog, dialog, resource).tree, { record: read.record, form: formOf(dialog), data: {} }, call, catalog.texts)
  const checked = (dialog: string, walked: WalkedDialog, form: Record<string, unknown>) => [...flowAnswerErrors(walked.inputs, answersOf(dialog), form, catalog.texts, locale), ...readErrors(walked, labelsOf(walked.inputs), catalog.texts)]

  // Before anything runs: the first dialog whole when no call comes before it, the others without their reads' choices
  const described = await describeFlow(action.run.steps, resource, catalog, read.record, call)
  const first = parts[0] && lead.length === 0 ? await walk(parts[0].dialog) : undefined
  // A flow with several dialogs takes answers by dialog name, and one with none takes no answers at all
  const strays = several
    ? Object.keys(answers).filter((name) => !parts.some((part) => part.dialog === name)).map((name): InputError => ({ input: name, message: text(locale)('noSuchDialog', { name }) }))
    : parts.length === 0
      ? Object.keys(answers).map((name): InputError => ({ input: name, message: text(locale)('noSuchInput', { name }) }))
      : []
  const errors = [
    ...strays,
    ...parts.flatMap((part, index) => {
      if (index === 0 && first) return checked(part.dialog, first, formOf(part.dialog))
      // A dialog that opens only while a condition holds is checked when it does, as only then is it known to
      if (part.when !== undefined) return []
      const inputs = described.dialogs[index]!.inputs.map(({ choices: _choices, ...input }) => input)
      return flowAnswerErrors(inputs, answersOf(part.dialog), formOf(part.dialog), catalog.texts, locale)
    }),
  ]
  // The choices' names from the walk that runs, for the first dialog; a later one's reads run after the approval, so its choices show by id
  const approvedInputs = (index: number) => (index === 0 && first ? first.inputs : described.dialogs[index]!.inputs.map(({ choices: _choices, ...input }) => input))
  const fields = parts.flatMap((part, index) => {
    const title = described.dialogs[index]!.tree.props.title
    return flowApprovalFields(approvedInputs(index), formOf(part.dialog)).map((field) => (several && typeof title === 'string' ? { ...field, label: `${title} › ${field.label}` } : field))
  })

  const run = async () => {
    const ran: Array<{ call: string; answer: unknown }> = []
    const scope = { stack: [], root: read.record, form: {} as Record<string, unknown>, data: {} as Record<string, unknown> }
    const labels = new Map<string, string>()
    // Each call in turn, its body filled from what the dialogs so far answered; the refusal it answers, if any
    const calls = async (steps: readonly CallStep[]) => {
      for (const step of steps) {
        // A session over MCP works in the organization its token names: it switches none
        if ('switchOrganization' in step) return JSON.stringify({ error: 'switch-not-supported', message: 'This action switches the organization the person works in, which only the app does', ran })
        // A call whose condition fails on what came before it is skipped, as the browser skips it
        if (!holdsOn(step.when, scope)) continue
        const answer = await actions.call(step.call, { method: 'POST', body: flowBody(step.body, (path) => scopeValue(scope, path)) })
        if (!answer.ok) {
          // A call that says how the flow ends when it fails ends it so, in the app's words, with where its link leads
          const failed = step.failed
          const lookup = (path: string) => scopeValue(scope, path)
          const ended = failed ? { ended: fillText(failed.text, (path) => valueText(lookup(path))), ...(failed.to && { link: { text: failed.link, path: appPath(fillAddressFrom(failed.to, lookup)) } }) } : {}
          return JSON.stringify({ error: answer.slug, message: answer.message, errors: functionErrors(answer.errors, labels, catalog.texts), ...ended, ran })
        }
        ran.push({ call: step.call, answer: answer.value })
        if (step.name !== undefined) scope.data = { ...scope.data, [step.name]: answer.value }
      }
      return
    }
    const refusedLead = await calls(lead)
    if (refusedLead) return refusedLead
    for (const [index, part] of parts.entries()) {
      // A dialog whose condition fails is skipped, its calls running after the ones before, as in the browser
      if (!holdsOn(part.when, scope)) {
        const refusedSkipped = await calls(part.calls)
        if (refusedSkipped) return refusedSkipped
        continue
      }
      const form = formOf(part.dialog)
      const walked = index === 0 && first ? first : await walk(part.dialog)
      const refused = checked(part.dialog, walked, form)
      if (refused.length > 0) return JSON.stringify({ error: 'invalid-input', message: text(locale)('refusedAnswers'), errors: refused, ran })
      for (const input of walked.inputs) labels.set(input.name, input.label)
      // Each input of this dialog replaces an earlier dialog's of that name, an unanswered one with nothing, as the browser merges its form
      const unanswered = Object.fromEntries(walked.inputs.map((input) => [input.name, undefined]))
      scope.form = { ...scope.form, ...unanswered, ...choiceIds(walked.inputs, form) }
      scope.data = { ...scope.data, ...walked.data }
      const refusedCall = await calls(part.calls)
      if (refusedCall) return refusedCall
    }
    if (!go) return JSON.stringify({ ran })
    // Where it goes is returned, unasked, as a link's is: an address in the app as its path
    const lookup = (path: string) => scopeValue(scope, path)
    const target = typeof go.go === 'string' ? goTarget(goText(go.go, lookup), { mail: true }) : { path: appPath(fillAddressFrom(go.go, lookup)) }
    if (!target) return JSON.stringify({ error: 'go-refused', message: text(locale)('goRefused'), ran })
    return JSON.stringify({ ran, go: 'url' in target ? target.url : target.path, ...(go.newTab && { new_tab: true }) })
  }
  return { errors, fields, run }
}

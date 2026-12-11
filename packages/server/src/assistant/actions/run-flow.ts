import { scopeValue } from '@protobase/layout'
import type { FlowStep } from '@protobase/schema'
import { flowBody, type Locale } from '@protobase/schema/internal'
import type { WriteTexts } from '../write-prompts'
import { functionErrors, type InputError } from './answer-errors'
import type { ActionTarget } from './action-target'
import { flowApprovalFields } from './approval-answers'
import { flowAnswerErrors } from './flow-answers'
import { flowInputs, walkFlow } from './flow-walk'

/** What a run is before it is approved: the answers it lists, or why it is refused; then what runs it once approved. */
export type PreparedRun = { errors: InputError[]; fields: Array<{ label: string; value: string }>; run: () => Promise<string> }

type CallStep = Extract<FlowStep, { call: string }>

/**
 * A flow on the record with `answers`: its dialogs walked with them, every function read made, and the answers
 * checked as its dialogs check them, before anything is approved; once approved, its calls run in order, each body
 * filled from the record, the answers and the reads. The first call a function refuses stops it, its problem worded
 * as the dialog words it under the inputs it names, with the calls that ran before it.
 */
export const prepareFlow = async (target: ActionTarget, answers: Record<string, unknown>, text: WriteTexts, locale: Locale): Promise<PreparedRun> => {
  const { action, resource, catalog, read, actions } = target
  if (action.run?.kind !== 'flow') throw new Error('Not a flow')
  const form = { ...answers }
  const values = { record: read.record, form, data: {} as Record<string, unknown> }
  const flow = await walkFlow(action.run.steps, resource, catalog, values, (fn, query) => actions.call(fn, { method: 'GET', query }))
  const inputs = flowInputs(flow)
  const labels = new Map(inputs.map((input) => [input.name, input.label]))
  const readErrors = flow.failed.flatMap(({ answer }) => functionErrors(answer.errors.length > 0 ? answer.errors : [{ code: answer.slug, message: answer.message }], labels, catalog.texts))
  const errors = [...flowAnswerErrors(inputs, answers, form, catalog.texts, locale), ...readErrors]
  const calls = action.run.steps.filter((step): step is CallStep => 'call' in step)
  const run = async () => {
    const scope = { stack: [], root: read.record, form, data: values.data }
    const ran: Array<{ call: string; answer: unknown }> = []
    for (const step of calls) {
      const answer = await actions.call(step.call, { method: 'POST', body: flowBody(step.body, (path) => scopeValue(scope, path)) })
      if (!answer.ok) return JSON.stringify({ error: answer.slug, message: answer.message, errors: functionErrors(answer.errors, labels, catalog.texts), ran })
      ran.push({ call: step.call, answer: answer.value })
    }
    return JSON.stringify({ ran })
  }
  return { errors, fields: flowApprovalFields(inputs, form, text), run }
}

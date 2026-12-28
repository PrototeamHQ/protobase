import { onlyNote, outside, resourceParameterFor, type WriteRecordToolsInput } from '../write-tool-limits'
import { keyParameter } from '../record-tool-args'
import { defineTool } from '../tools'
import { writeText } from '../write-messages'
import { describedResource, recordName } from '../write-prompts'
import { actionApproval } from './action-approval'
import { actionParameter, actionTarget } from './action-target'
import { refusalText } from './answer-errors'
import { linkOf } from './describe-action'
import { prepareFlow } from './run-flow'
import { prepareRecordAction } from './run-record-action'

const answersOf = (value: unknown) => (value === undefined ? {} : typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined)

/**
 * Runs one action on one record as the caller, once they approve it: an update, create, delete or AI action as the app's
 * button runs it, a flow by its function calls with the answers its dialogs would take.
 */
export const runActionTool = (input: WriteRecordToolsInput = {}) =>
  defineTool({
    name: 'run_action',
    description: `Runs one action on one record as you, as its button in the app does, and returns what ran as JSON. Pass the answers to its inputs in inputs, as get_action's input_schema gives them, and the etag get_record or get_action gave to fail when the record changed since. The action's condition is checked on the record as it is now, and the answers as its dialog checks them, before the user approves the run in their client; nothing runs without it. A flow calls its functions in order: one that refuses stops it with { error, message, errors }, each error naming the input it is about, and ran, the calls before it; one that ends by going somewhere returns where in go, with new_tab when it opens a new tab. A link returns where it goes, unasked.${onlyNote(input)}`,
    parameters: {
      type: 'object',
      properties: {
        resource: resourceParameterFor(input),
        key: keyParameter,
        action: actionParameter,
        inputs: { type: 'object', description: "The answers to the action's inputs, by name, as get_action's input_schema gives them." },
        etag: { type: 'string', description: 'The etag get_record or get_action gave, to fail when the record changed since.' },
      },
      required: ['resource', 'key', 'action'],
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    run: async (args, context) => {
      const answers = answersOf(args.inputs)
      if (!answers) return refusalText('invalid-argument', 'Pass inputs as an object of answers by input name; nothing ran.', [])
      const limited = typeof args.resource === 'string' ? outside(input, args.resource) : undefined
      if (limited) return limited
      const target = await actionTarget(args, context, typeof args.etag === 'string' && args.etag ? args.etag : undefined)
      if (typeof target === 'string') return target
      const { action, resource, key, read } = target
      if (target.refusal !== undefined) return refusalText('does-not-apply', `${target.refusal}; nothing ran.`, [])
      if (action.run.kind === 'link') return JSON.stringify({ link: linkOf(action, read.record) })
      // The limit reaches the resource a create action writes and those a flow's targeted functions act on
      const { run } = action
      const written = run.kind === 'create' ? [run.resource] : run.kind === 'flow' ? run.steps.flatMap((step) => ('call' in step ? target.actions.targetOf(step.call) ?? [] : [])) : []
      const beyond = written.find((name) => outside(input, name))
      if (beyond) return outside(input, beyond)!
      const locale = context.locale ?? 'en'
      const words = writeText(locale)
      const prepared = action.run.kind === 'flow' ? await prepareFlow(target, answers, words, locale) : prepareRecordAction(target, context.records, answers, words, locale)
      if (prepared.errors.length > 0) return refusalText('invalid-input', 'Some answers are refused; nothing ran.', prepared.errors)
      const described = describedResource({ models: target.catalog.models, views: target.catalog.views }, resource)
      const answer = await context.approve(actionApproval(action, recordName(described, key, read.record), prepared.fields, locale))
      if (answer !== 'approved') return `The user did not approve this action (${answer}); nothing ran.`
      return prepared.run()
    },
  })

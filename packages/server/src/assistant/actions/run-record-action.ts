import { updateValues, type Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'
import { refused } from '../record-tool-args'
import type { ToolRecords } from '../records'
import type { WriteTexts } from '../write-prompts'
import type { ActionTarget } from './action-target'
import { updateApprovalFields } from './approval-answers'
import { updateAnswers } from './input-answers'
import type { PreparedRun } from './run-flow'

const text = messages('assistant/action')

const ran = (target: ActionTarget, etag: string) => JSON.stringify({ ran: target.action.name, etag })

/**
 * An update, create, delete or AI action on the record: an update's or a create's answers checked as its dialog checks
 * them, the others taking none; once approved, the write it makes with the ETag the record was read with, so a change made since fails it.
 */
export const prepareRecordAction = (target: ActionTarget, records: ToolRecords, answers: Record<string, unknown>, words: WriteTexts, locale: Locale): PreparedRun => {
  const { action, resource, key, read, actions } = target
  const { run } = action
  if (run?.kind === 'update') {
    const inputs = action.inputs ?? []
    const { values, errors } = updateAnswers(inputs, answers, read.record, locale)
    const write = () => records.update(resource, key, updateValues(run.values, values, new Date()), { etag: read.etag }).then((record) => ran(target, record.etag), refused)
    return { errors, fields: updateApprovalFields(inputs, values, words), run: write }
  }
  if (run?.kind === 'create') {
    const inputs = action.inputs ?? []
    const { values, errors } = updateAnswers(inputs, answers, read.record, locale)
    const write = () => actions.create(resource, key, action.name, values).then((created) => JSON.stringify({ ran: action.name, created: created.resource, record: created.record }), refused)
    return { errors, fields: updateApprovalFields(inputs, values, words), run: write }
  }
  const errors = Object.keys(answers).map((name) => ({ input: name, message: text(locale)('noSuchInput', { name }) }))
  if (run?.kind === 'delete') return { errors, fields: [], run: () => records.delete(resource, key, { etag: read.etag }).then(() => JSON.stringify({ ran: action.name, deleted: true }), refused) }
  if (run?.kind === 'ai') return { errors, fields: [], run: () => actions.generate(resource, key, action.name, read.etag).then((record) => ran(target, record.etag), refused) }
  throw new Error(`The action "${action.name}" is no update, create, delete or AI action`)
}

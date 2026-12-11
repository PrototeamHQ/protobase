import type { ActionModel } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'
import { messages } from '../../locale/messages'
import type { ApprovalRequest } from '../approval'
import { shown, type ApprovalField } from '../write-prompts'

const text = messages('assistant/action')

/**
 * The approval of running `action` on the record named `record`: `Send on Invoice #42 "ACME"?`, with the action's
 * question, that it cannot be undone for a `danger` one, and each answer by its input's label.
 */
export const actionApproval = (action: ActionModel, record: string, answers: readonly ApprovalField[], locale: Locale): ApprovalRequest => {
  const danger = action.variant === 'danger'
  const body = [action.confirm, danger ? text(locale)('cannotUndo') : undefined].filter((part): part is string => part !== undefined).map(shown).join('\n\n')
  return {
    title: text(locale)('asked', { action: shown(action.label), record }),
    ...(body !== '' && { body }),
    ...(answers.length > 0 && { fields: [...answers] }),
    ...(danger && { tone: 'danger' as const }),
    approveLabel: shown(action.label),
    rejectLabel: text(locale)('reject'),
  }
}

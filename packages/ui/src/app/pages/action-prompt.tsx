import { lazy, Suspense } from 'react'
import type { ActionModel } from '@protobase/schema'
import { ActionInputsDialog } from './action-inputs/action-inputs-dialog'
import { ConfirmAction } from './confirm-action'
import { flowParts, type CallStep, type FlowAnswers } from '../dialogs/flow-steps'
import type { LayoutRecord } from './record-scope'
import type { DialogWording } from './action-wording'

// A flow's dialog draws a layout, whose blocks hold actions again: it loads when one opens
const FlowDialog = lazy(() => import('../dialogs/flow-dialog').then((module) => ({ default: module.FlowDialog })))

/** Whether the action is drawn in red, as one that destroys or interrupts something: a delete, or one with `variant: 'danger'`. */
export const isDanger = (action: ActionModel) => action.variant === 'danger' || action.run?.kind === 'delete'

/** Whether the action is a flow that opens a dialog, which only its own record's button can run. */
export const opensDialog = (action: ActionModel) => action.run?.kind === 'flow' && flowParts(action.run.steps).parts.length > 0

/** Whether pressing the action's button opens a dialog first: to ask its question, for its inputs, or a flow's. */
export const asksFirst = (action: ActionModel) => Boolean(action.confirm || action.inputs?.length || opensDialog(action))

type ActionPromptProps = {
  action: ActionModel
  label: string
  /** The dialog's title, the label (asked as a question when it only confirms) by default. */
  title?: string
  danger?: boolean
  /** The records it runs on, whose fields a checklist may take its boxes from. */
  records?: Array<Record<string, unknown>>
  /** Their titles, which a dialog for several names. */
  names?: string[]
  /** What its inputs' drafts are kept under, such as the action and its record. */
  draftKey?: string
  /** How the block that opened it words the dialog of an action that asks its question or inputs. */
  wording?: DialogWording
  /** The record a flow's dialogs open on. */
  scope?: LayoutRecord
  /** What a flow's calls before its first dialog answered. */
  led?: FlowAnswers
  onCancel: () => void
  /** Runs an action without inputs once its question is answered. */
  onConfirm: () => void
  /** Runs it with the answers to its inputs, throwing its failure for the dialog to show. */
  onSubmit: (values: Record<string, unknown>) => Promise<void>
  /** Runs the calls of a flow's dialog, resolving to the answers with its named calls', throwing their failure for the dialog to show; `last` ends the flow. */
  onFlow?: (calls: CallStep[], answers: FlowAnswers, last: boolean) => Promise<FlowAnswers>
  /** Called once a flow's last dialog is done. */
  onDone?: () => void
}

/** The dialog an action that asks first opens: a flow's dialogs, its inputs, or else its question. */
export const ActionPrompt = ({ action, label, title, danger, records, names, draftKey, wording, scope, led, onCancel, onConfirm, onSubmit, onFlow, onDone }: ActionPromptProps) => {
  const { inputs } = action
  if (opensDialog(action) && onFlow)
    return (
      <Suspense>
        <FlowDialog action={action} label={label} danger={danger} scope={scope} {...(led && { led })} onCancel={onCancel} onCalls={onFlow} onDone={onDone ?? onCancel} />
      </Suspense>
    )
  if (inputs?.length) return <ActionInputsDialog action={{ ...action, inputs }} label={label} {...(title !== undefined && { title })} danger={danger} records={records} names={names} {...(draftKey !== undefined && { draftKey })} {...(wording && { wording })} onCancel={onCancel} onSubmit={onSubmit} />
  return <ConfirmAction action={action} label={label} {...(title !== undefined && { title })} {...(wording && { wording })} danger={danger} onCancel={onCancel} onConfirm={onConfirm} />
}

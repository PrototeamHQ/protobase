import type { FlowStep } from '@protobase/schema'
import type { DialogModel } from '@protobase/layout'
import { walkDialog, type DialogRead, type DialogValues, type FailedRead, type WalkedDialog } from './dialog-walk'
import type { ActionCatalog } from './tool-actions'

type CallStep = Extract<FlowStep, { call: string }>

/** A flow cut at its dialogs: the calls before the first, and each dialog with the calls its button runs, as the browser runs them. */
export const flowParts = (steps: readonly FlowStep[]) => {
  const lead: CallStep[] = []
  const parts: Array<{ dialog: string; calls: CallStep[] }> = []
  for (const step of steps) {
    if ('dialog' in step) parts.push({ dialog: step.dialog, calls: [] })
    else (parts.at(-1)?.calls ?? lead).push(step)
  }
  return { lead, parts }
}

/** The dialog `/api/meta` serves the caller on `resource`, which serves no flow without its dialogs. */
export const servedDialog = (catalog: ActionCatalog, name: string, resource: string): DialogModel => {
  const model = catalog.dialogs.find((dialog) => dialog.name === name && dialog.resource === resource)
  if (!model) throw new Error(`The flow's dialog "${name}" was not served for ${resource}`)
  return model
}

export type WalkedFlow = { dialogs: Array<{ name: string } & WalkedDialog>; failed: FailedRead[] }

/**
 * Describes the dialogs a flow opens on a record of `resource`, in order, without answers: each draws on the record and
 * the reads that need no answer, as `get_action` shows them. A dialog that a call comes before reads nothing, as the
 * browser opens it only once that call ran, which its reads may need.
 */
export const describeFlow = async (steps: readonly FlowStep[], resource: string, catalog: ActionCatalog, record: Record<string, unknown>, read: DialogRead): Promise<WalkedFlow> => {
  const { lead, parts } = flowParts(steps)
  const dialogs: WalkedFlow['dialogs'] = []
  for (const [index, { dialog }] of parts.entries()) {
    const values: DialogValues = { record, data: {} }
    const afterCall = lead.length > 0 || parts.slice(0, index).some((part) => part.calls.length > 0)
    dialogs.push({ name: dialog, ...(await walkDialog(servedDialog(catalog, dialog, resource).tree, values, afterCall ? undefined : read, catalog.texts)) })
  }
  return { dialogs, failed: dialogs.flatMap((dialog) => dialog.failed) }
}

/** A dialog's title and description as text, for a client that reads what the dialog says. */
export const dialogText = (dialog: WalkedDialog) => [dialog.tree.props.title, dialog.tree.props.description].filter((part) => typeof part === 'string' && part !== '').join('\n\n')

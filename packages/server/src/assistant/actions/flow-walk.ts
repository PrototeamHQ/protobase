import type { FlowStep } from '@protobase/schema'
import { walkDialog, type DialogRead, type DialogValues, type FailedRead, type WalkedDialog } from './dialog-walk'
import type { ActionCatalog } from './tool-actions'

export type WalkedFlow = { dialogs: Array<{ name: string } & WalkedDialog>; failed: FailedRead[] }

/**
 * Walks the dialogs a flow opens on a record of `resource`, in order, on one set of `values`: a later dialog reads the
 * inputs and function reads of those before it. Each dialog is the one `/api/meta` serves the caller, which serves no
 * flow without its dialogs.
 */
export const walkFlow = async (steps: readonly FlowStep[], resource: string, catalog: ActionCatalog, values: DialogValues, read: DialogRead): Promise<WalkedFlow> => {
  const dialogs: WalkedFlow['dialogs'] = []
  for (const step of steps) {
    if (!('dialog' in step)) continue
    const model = catalog.dialogs.find((dialog) => dialog.name === step.dialog && dialog.resource === resource)
    if (!model) throw new Error(`The flow's dialog "${step.dialog}" was not served for ${resource}`)
    dialogs.push({ name: step.dialog, ...(await walkDialog(model.tree, values, read, catalog.texts)) })
  }
  return { dialogs, failed: dialogs.flatMap((dialog) => dialog.failed) }
}

/** Every input the flow's dialogs ask for, in order. */
export const flowInputs = (flow: WalkedFlow) => flow.dialogs.flatMap((dialog) => dialog.inputs)

/** A dialog's title and description as text, for a client that reads what the dialog says. */
export const dialogText = (dialog: WalkedDialog) => [dialog.tree.props.title, dialog.tree.props.description].filter((part) => typeof part === 'string' && part !== '').join('\n\n')

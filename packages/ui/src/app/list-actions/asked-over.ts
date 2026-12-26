import type { ActionModel } from '@protobase/schema'
import { actionFor } from '@protobase/layout'
import type { LayoutRecord } from '../pages/record-scope'

/** An action with `confirmWhen` asks a selection its question once when it holds on any of the records, else asks nothing. */
export const askedOver = (action: ActionModel, selection: readonly LayoutRecord[]): ActionModel => {
  if (action.confirmWhen === undefined) return action
  if (selection.some((record) => actionFor(action, record.record, {}, record.permissions?.actions)?.confirm !== undefined)) return action
  const { confirm: _confirm, confirmWhen: _when, ...quiet } = action
  return quiet
}

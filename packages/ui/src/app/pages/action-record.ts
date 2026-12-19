import type { ActionModel } from '@protobase/schema'
import { flowParts } from '../dialogs/flow-steps'

/** Whether the action runs only on a record: an update, a create from it, a delete, an AI fill, or a flow that opens a dialog on it. */
export const needsRecord = ({ run }: ActionModel) => {
  if (run?.kind === 'update' || run?.kind === 'create' || run?.kind === 'delete' || run?.kind === 'ai') return true
  return run?.kind === 'flow' && flowParts(run.steps).parts.length > 0
}

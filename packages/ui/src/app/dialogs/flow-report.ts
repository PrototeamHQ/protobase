import type { ActionModel } from '@protobase/schema'
import { reportError } from '../error-reporting'
import { strongSignInMinutes } from '../strong-sign-in'
import { StepUpDeclined } from '../step-up-prompt'

/**
 * Reports a flow's failure to the app's error tracking when its action asks for it (`report`), with its own tags; a
 * step-up the person closed, or one the server asks for before the call goes again, is no failure.
 */
export const reportFlowFailure = (action: ActionModel, error: unknown) => {
  if (!action.report || error instanceof StepUpDeclined || strongSignInMinutes(error) !== undefined) return
  reportError(error, action.report === true ? undefined : action.report.tags)
}

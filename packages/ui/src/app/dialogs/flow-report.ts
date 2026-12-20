import { isApiError } from '@protobase/client'
import type { ActionModel } from '@protobase/schema'
import { fillText, valueText } from '@protobase/schema/internal'
import { reportError } from '../error-reporting'
import { strongSignInMinutes } from '../strong-sign-in'
import { StepUpDeclined } from '../step-up-prompt'

// A refusal the flow names as no fault: by its problem's slug, such as `trial-ended`, or its HTTP status, such as `409`
const excepted = (error: unknown, except: readonly string[]) => isApiError(error) && (except.includes(error.slug) || except.includes(String(error.status)))

/**
 * Reports a flow's failure to the app's error tracking when its action asks for it (`report`), with its own tags and
 * contexts, their `{{field}}` slots read through `lookup`, the record it runs on; a step-up the person closed, one the
 * server asks for before the call goes again, and a refusal the flow names in `except` are no fault to report.
 */
export const reportFlowFailure = (action: ActionModel, error: unknown, lookup: (path: string) => unknown = () => undefined) => {
  const { report } = action
  if (!report || error instanceof StepUpDeclined || strongSignInMinutes(error) !== undefined) return
  if (report === true) return reportError(error)
  if (excepted(error, report.except ?? [])) return
  const contexts = report.contexts && Object.fromEntries(Object.entries(report.contexts).map(([name, keys]) => [name, Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, fillText(value, (path) => valueText(lookup(path)))]))]))
  reportError(error, report.tags, contexts)
}

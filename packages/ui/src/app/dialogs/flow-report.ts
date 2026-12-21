import { isApiError } from '@protobase/client'
import type { ActionModel } from '@protobase/schema'
import { fillText, valueText } from '@protobase/schema/internal'
import { reportError } from '../error-reporting'
import { isFlowFailure, reportedFailure } from './flow-ended'

// A refusal the flow names as no fault: by its problem's slug, such as `trial-ended`, or its HTTP status, such as `409`
const excepted = (error: unknown, except: readonly string[]) => isApiError(error) && (except.includes(error.slug) || except.includes(String(error.status)))

/**
 * Reports a flow's failure to the app's error tracking when its action asks for it (`report`), with its own tags and
 * contexts, their `{{field}}` slots read through `lookup`, the record it runs on; a step-up the person closed, one the
 * server asks for before the call goes again, and a refusal the flow names in `except` are no fault to report. A failure
 * a call's own words ended the flow on is reported as the server's own.
 */
export const reportFlowFailure = (action: ActionModel, failed: unknown, lookup: (path: string) => unknown = () => undefined) => {
  const { report } = action
  const error = reportedFailure(failed)
  if (!report || !isFlowFailure(error)) return
  if (report === true) return reportError(error)
  if (excepted(error, report.except ?? [])) return
  const contexts = report.contexts && Object.fromEntries(Object.entries(report.contexts).map(([name, keys]) => [name, Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, fillText(value, (path) => valueText(lookup(path)))]))]))
  reportError(error, report.tags, contexts)
}

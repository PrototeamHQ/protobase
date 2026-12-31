import type { ResourceModel } from '@protobase/schema'
import { hasAiFields } from './ai/ai-fields'
import { capturedBy } from './changes/capture-sql'
import { changesSchema, type EventsOptions } from './changes/events-options'
import { hasBuckets } from './computed/buckets-targets'
import { commentsResource, commentsView } from './comments/record-comments'
import { deadLetters, deadLettersView } from './effects/dead-letters'
import { hasEffects } from './effects/effects-module'
import { activityResource, activityView } from './history/activity'
import { failedJobs, failedJobsView } from './jobs/failed-jobs'
import { mailFeedbackResource, mailFeedbackView } from './mail/feedback/mail-feedback-resource'
import { syncIssues, syncIssuesView } from './sync/issues-resource'
import type { SyncLists } from './sync/list-readers'
import { syncLog, syncLogView } from './sync/log-resource'
import { unsubscribesResource, unsubscribesView } from './mail/unsubscribe/unsubscribes-resource'

export type BuiltInInput = {
  models: ResourceModel[]
  /** Whether the app declares jobs of its own. */
  jobs: boolean
  /** Whether the app sends notifications. */
  notifications: boolean
  /** Whether bulk mail carries a one-click unsubscribe (`unsubscribe`). */
  unsubscribe?: boolean
  /** Whether the app takes the bounces and complaints of its mail (`mailFeedback`). */
  mailFeedback?: boolean
  events?: EventsOptions
  /** Where the app is served, for the links in the lists of the syncs, and the names of its users. */
  origin?: string
  names?: SyncLists['names']
}

/**
 * The resources and views the API adds beside the app's own, by what the app uses: Failed jobs once anything runs
 * jobs (events, history, comments, AI fields, notifications, time rollups or the app's jobs), Activity with history, Comments
 * with comments, Dead letters with effects, Sync issues and Sync log with a sync, Unsubscribes with `unsubscribe`, and Mail feedback, whose events are raised by
 * jobs, with `mailFeedback`.
 */
export const builtInResources = ({ models, jobs, notifications, unsubscribe = false, mailFeedback = false, events, origin, names }: BuiltInInput) => {
  const withComments = models.some((model) => model.comments)
  const withJobs = jobs || models.some(capturedBy(models)) || withComments || hasAiFields(models) || notifications || models.some(hasBuckets) || mailFeedback
  const withHistory = models.some((model) => model.history)
  const withEffects = models.some(hasEffects)
  const synced = models.flatMap(({ name, sync }) => (sync ? [{ name, ...sync }] : []))
  const lists = { labels: Object.fromEntries(synced.map(({ source, label }) => [source, label])), ...(origin !== undefined && { origin }), ...(names && { names }) }
  const resources = [
    ...(withJobs ? [failedJobs] : []),
    ...(withHistory ? [activityResource(changesSchema(events), { tenant: models.some((model) => model.history && model.tenant) })] : []),
    ...(withComments ? [commentsResource({ tenant: models.some((model) => model.comments && model.tenant) })] : []),
    ...(withEffects ? [deadLetters] : []),
    ...(synced.length > 0 ? [syncIssues(synced.map(({ name }) => name), lists), syncLog(lists)] : []),
    ...(unsubscribe ? [unsubscribesResource] : []),
    ...(mailFeedback ? [mailFeedbackResource] : []),
  ]
  const views = [...(withJobs ? [failedJobsView] : []), ...(withHistory ? [activityView] : []), ...(withComments ? [commentsView] : []), ...(withEffects ? [deadLettersView] : []), ...(synced.length > 0 ? [syncIssuesView, syncLogView] : []), ...(unsubscribe ? [unsubscribesView] : []), ...(mailFeedback ? [mailFeedbackView] : [])]
  return { resources, views }
}

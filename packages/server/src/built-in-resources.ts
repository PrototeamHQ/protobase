import { changesSchema, type EventsOptions } from './changes/events-options'
import { hasJobs, type JobSources } from './jobs/has-jobs'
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

export type BuiltInInput = JobSources & {
  /** Whether bulk mail carries a one-click unsubscribe (`unsubscribe`). */
  unsubscribe?: boolean
  events?: EventsOptions
  /** Where the app is served, for the links in the lists of the syncs, and the names of its users. */
  origin?: string
  names?: SyncLists['names']
}

/** The resources and views the API adds beside the app's own, by what the app uses. */
export const builtInResources = (input: BuiltInInput) => {
  const { models, unsubscribe = false, mailFeedback = false, events, origin, names } = input
  const withJobs = hasJobs(input)
  const withComments = models.some((model) => model.comments)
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

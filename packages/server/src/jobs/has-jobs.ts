import type { ResourceModel } from '@protobase/schema'
import { hasAiFields } from '../ai/ai-fields'
import { isCaptured } from '../changes/capture-sql'
import { hasBuckets } from '../computed/buckets-targets'
import type { RealtimeOptions } from '../realtime/relay/realtime-options'

export type JobSources = {
  models: readonly ResourceModel[]
  jobs: readonly unknown[]
  openIdProvider?: boolean
  senderVerification?: boolean
  mailFeedback?: boolean
  webhooks?: object
  workflows?: object
  notifications?: object
  realtime?: RealtimeOptions
}

export const hasSync = (model: ResourceModel) => model.sync !== undefined

/** The jobs schema and Failed jobs page serve the same queues. Live resources can use the relay even without declared channels. */
export const hasJobs = (app: JobSources) => {
  const { models } = app
  return app.jobs.length > 0 || Boolean(app.openIdProvider || app.senderVerification || app.mailFeedback || app.webhooks || app.workflows || app.notifications || app.realtime?.relay)
    || models.some(isCaptured) || models.some((model) => model.comments || model.live)
    || hasAiFields(models) || models.some(hasBuckets) || models.some(hasSync)
}

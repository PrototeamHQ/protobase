import type { ResourceModel } from '@protobase/schema'
import { grantInput } from '../record-grants/module'
import { queryInput } from '../assistant/query-runner/query-input'
import { logoutJobsInput } from '../better-auth/openid-provider/session-logouts'
import type { StoreNames } from '../better-auth/store/store-names'
import { capturedBy, streamOnly } from '../changes/capture-sql'
import { changesInput } from '../changes/changes-input'
import { changesSchema, type EventsOptions } from '../changes/events-options'
import { hasBuckets } from '../computed/buckets-targets'
import { computedInput, computedOn } from '../computed/computed-input'
import { derivedInput } from '../derived/derived-module'
import { derivedNames } from '../derived/derived-sql'
import { effectsInput, hasEffects } from '../effects/effects-module'
import { mailFeedbackResource } from '../mail/feedback/mail-feedback-resource'
import type { NotificationsOptions } from '../notifications/options'
import { notificationsTargets } from '../notifications/notifications-targets'
import { relayed, sqlSends, type RealtimeOptions } from '../realtime/relay/realtime-options'
import { relayInput } from '../relay/relay-targets'
import { appRelayChannels, type RelayApp } from '../relay/realtime-channels'
import type { StatusOptions } from '../status/options'
import { statusTargets } from '../status/status-targets'
import type { WebhooksOptions } from '../webhooks/table/options'
import { webhooksTargets } from '../webhooks/table/webhooks-targets'
import type { WorkflowsOptions } from '../workflows/options'
import { workflowsTargets } from '../workflows/workflows-targets'
import { hasSync, syncInput } from '../sync/sync-module'
import type { ModuleTargets } from './modules'
import { noInput } from './schema-module'

/** What of an app decides which schema modules it needs. */
export type ModuleApp = {
  models: readonly ResourceModel[]
  views: RelayApp['views']
  /** The app's own jobs. */
  jobs: readonly unknown[]
  signIn: boolean
  /** The OpenID provider queues back-channel logout even in an app without jobs of its own. */
  openIdProvider?: boolean
  /** The auth store's names with sign-in on, whose users the notifications and statuses tables point at and whose sessions the relay's trigger is on. */
  authStore?: StoreNames
  mailFeedback?: boolean
  unsubscribe?: boolean
  webhooks?: WebhooksOptions
  workflows?: Pick<WorkflowsOptions, 'schema' | 'storage' | 'customSteps'>
  notifications?: NotificationsOptions
  status?: StatusOptions
  calls?: object
  realtime?: RealtimeOptions
  /** Where captured changes live (`events` in `protobase.config.ts`). */
  events?: EventsOptions
  /** Whether the tables users add serve (`userTables`). */
  userTables?: boolean
  /** Whether read-only queries run, of the built-in assistant or the MCP endpoint's `sql`, as a role of their own that must not read the auth store. */
  readOnlyQueries?: boolean
  /** Whether the built-in assistant serves, whose conversations are kept in the assistant schema. */
  assistant?: boolean
  /** Whether the app has API functions, any of which may be a TCP bridge whose tokens are kept in the limits schema. */
  functions?: boolean
  /** Whether the app has form templates or a form source, whose submissions count in the limits schema. */
  forms?: boolean
  /** Whether the app serves the Supabase-compatible API (`supabaseApi`), whose roles may call only the functions granted to them by name. */
  supabaseApi?: boolean
  /** Whether the app keeps people's consent choices in its own records (`consentRecordsSettings`). */
  consentRecords?: boolean
}

/**
 * The schema modules `app` needs, in their order, each with what it takes from the app: the same for `protobase
 * migration`, which writes them, and the server, which reads the record of migrations for them.
 */
export const neededModules = (app: ModuleApp): ModuleTargets => {
  // Mail feedback's events are captured from its table like the app's own resources' events.
  const captured = app.mailFeedback ? [...app.models, mailFeedbackResource.toModel()] : app.models
  const comments = app.models.some((model) => model.comments)
  const aiFields = app.models.some((model) => Object.values(model.fields).some((field) => field.ai))
  // The relay's channels the app uses or can be moved to by the platform's switch, which the developer's environment lacks.
  const relayChannels = appRelayChannels(app.realtime?.relay, { views: app.views, models: app.models, signIn: app.signIn })
  // Events and history are captured with a dispatch job, events delivered, mentions mailed, AI fields filled and
  // notifications sent by jobs, whose waiting and failed ones webhooks lists, workflows run by them, and time rollups
  // refreshed by one.
  // A live table only the change stream serves takes no trigger, but the change capture's step logs its old rows whole.
  const changes = captured.some(capturedBy(captured)) || captured.some(streamOnly)
  const jobs = app.jobs.length > 0 || changes || comments || aiFields || app.models.some(hasBuckets) || Boolean(app.openIdProvider || app.webhooks || app.workflows || app.notifications || relayChannels)
  // The history table lives in the changes schema too.
  const events = { names: { schema: changesSchema(app.events) }, resources: {} }
  // The rate limits every process shares count sign-ins, public forms, call guests and workflow webhooks; its single-use
  // keys hold MCP approvals, which need sign-in, and the tokens of TCP bridges, which are functions.
  const limits = app.signIn || Boolean(app.calls || app.workflows || app.functions || app.forms)
  return {
    ...(jobs && { jobs: app.openIdProvider ? logoutJobsInput(app.authStore) : noInput }),
    ...(app.models.some((model) => model.recordGrants) && { record_grants: grantInput(app.models, app.authStore) }),
    ...(app.mailFeedback && { mail_feedback: noInput }),
    ...(app.models.some(computedOn) && { computed: computedInput(app.models) }),
    ...(changes && { changes: changesInput(captured, app.events) }),
    ...(app.events?.stream && { change_stream: events }),
    ...(app.models.some((model) => model.history) && { history: events }),
    ...(derivedNames(app.models).length > 0 && { derived: derivedInput(app.models) }),
    ...(app.models.some(hasEffects) && { effects: effectsInput(app.models, app.events) }),
    ...(app.models.some(hasSync) && { sync: syncInput(app.models, app.events) }),
    ...(comments && { comments: noInput }),
    ...(app.webhooks && webhooksTargets(app.webhooks, app.events)),
    ...(app.workflows && workflowsTargets(app.workflows)),
    ...(app.notifications && notificationsTargets(app.notifications, app.authStore)),
    ...(app.status && statusTargets(app.status, app.authStore)),
    ...(app.calls && { calls: noInput }),
    // Without sign-in there are no sessions to end and no members to keep, only visitors: the relay needs nothing of the database.
    ...(relayChannels && app.signIn && { relay: relayInput(relayChannels, app.models, app.authStore, app.realtime?.relay?.notices, Boolean(app.realtime?.relay?.presence)) }),
    ...(relayed(app.realtime) && { realtime_relay: noInput }),
    ...(relayChannels && { realtime_broadcasts: noInput }),
    // The id the relay's live tokens carry, which a release's migrate changes and revokes when the config code changed.
    ...(relayChannels && { live_access: noInput }),
    ...(sqlSends(app.realtime) && { channel_sends: noInput }),
    ...(app.userTables && { user_tables: noInput }),
    ...(app.unsubscribe && { unsubscribes: noInput }),
    ...(app.readOnlyQueries && { query: queryInput(app.models, app.authStore) }),
    ...(limits && { limits: noInput }),
    ...(app.assistant && { assistant: noInput }),
    ...(app.consentRecords && { consent: noInput }),
    ...(app.supabaseApi && { function_privileges: noInput }),
  }
}

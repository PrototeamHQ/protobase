import type { ResourceModel } from '@protobase/schema'
import { queryInput } from '../assistant/query-runner/query-input'
import { storeNames, type StoreNamesSource } from '../better-auth/store/store-names'
import type { EventsOptions } from '../changes/events-options'
import { computedInput } from '../computed/computed-input'
import { derivedInput } from '../derived/derived-module'
import { notificationsTargets } from '../notifications/notifications-targets'
import type { NotificationsOptions } from '../notifications/options'
import type { RealtimeRelaySettings } from '../relay/relay-options'
import { relayInput } from '../relay/relay-targets'
import type { StatusOptions } from '../status/options'
import { statusTargets } from '../status/status-targets'
import type { WebhooksOptions } from '../webhooks/table/options'
import { webhooksTargets } from '../webhooks/table/webhooks-targets'
import type { WorkflowsOptions } from '../workflows/options'
import { workflowsTargets } from '../workflows/workflows-targets'
import { modulesSql } from './modules-sql'
import { noInput } from './schema-module'

// Each feature's schema modules as a migration writes them on a database without them, for tests and tools that make a
// feature's tables directly. The jobs schema some of them need is not part of them (`jobsSchemaSql`).

/** The webhooks schema, and its delivery log with `deliveryLog`. */
export const webhooksSchemaSql = (options: WebhooksOptions = {}, events?: EventsOptions) => modulesSql(webhooksTargets(options, events))

/** The workflows schema, and its storage configurations and custom steps while they are on. */
export const workflowsSchemaSql = (options: Pick<WorkflowsOptions, 'schema' | 'storage' | 'customSteps'> = {}) => modulesSql(workflowsTargets(options))

/** The devices and history tables, but for one a store of the app's own replaces; with `auth`, pointing at its users. */
export const notificationsSchemaSql = (options: NotificationsOptions = {}, auth?: StoreNamesSource) => modulesSql(notificationsTargets(options, auth && storeNames(auth)))

/** The statuses table, pointing at the users of `auth`. */
export const statusSchemaSql = (options: StatusOptions, auth: StoreNamesSource) => modulesSql(statusTargets(options, storeNames(auth)))

/** The calls schema. */
export const callsSchemaSql = () => modulesSql({ calls: noInput })

/** The relay's trigger on the sessions table of `auth`, and `realtime.members` with the triggers of `channels`. */
export const relaySchemaSql = (auth: StoreNamesSource, channels: RealtimeRelaySettings['channels'], models: readonly ResourceModel[], presence = false) =>
  modulesSql({ relay: relayInput(channels, models, storeNames(auth), undefined, presence) })

/** The `realtime_relay` schema of several processes. */
export const realtimeRelaySchemaSql = () => modulesSql({ realtime_relay: noInput })

/** The table of the live tokens' access id, which a release's `migrate` writes. */
export const liveAccessSchemaSql = () => modulesSql({ live_access: noInput })

/** `realtime.send()` and `realtime.broadcast_changes()`, which broadcast to the relay as logical messages. */
export const realtimeBroadcastsSchemaSql = () => modulesSql({ realtime_broadcasts: noInput })

/** The `channels` schema of SQL's broadcasts to the record channels. */
export const channelSendsSchemaSql = () => modulesSql({ channel_sends: noInput })

/** The rollups and formulas of `models`, with their values set and their time rollups filled. */
export const computedSchemaSql = (models: readonly ResourceModel[]) => modulesSql({ computed: computedInput(models) })

/** The derived schema, with each derived value of `models` declared and its fill enqueued into the jobs schema. */
export const derivedSchemaSql = (models: readonly ResourceModel[]) => modulesSql({ derived: derivedInput(models) })

/** The schemas of user tables and of their definitions, and pg_trgm. */
export const userTablesSchemaSql = () => modulesSql({ user_tables: noInput })

/** The comments table of the resources with `.comments()`. */
export const commentsSchemaSql = () => modulesSql({ comments: noInput })

/** The table of the bounces and complaints of the mail the app sends. */
export const mailFeedbackSchemaSql = () => modulesSql({ mail_feedback: noInput })

/** The table of who unsubscribed from which topic of the bulk mail. */
export const unsubscribesSchemaSql = () => modulesSql({ unsubscribes: noInput })

/** The role of read-only queries and its runner, with select on the tables of `models` but those of `auth`'s store. */
export const querySchemaSql = (models: readonly ResourceModel[], auth?: StoreNamesSource) => modulesSql({ query: queryInput(models, auth && storeNames(auth)) })

/** The `limits` schema of the rate limits every process serving the app shares. */
export const limitsSchemaSql = () => modulesSql({ limits: noInput })

/** The append-only consent records of an app that keeps its own. */
export const consentSchemaSql = () => modulesSql({ consent: noInput })

/** The `assistant` schema of the built-in assistant's conversations. */
export const assistantSchemaSql = () => modulesSql({ assistant: noInput })

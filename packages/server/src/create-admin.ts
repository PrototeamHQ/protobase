import { checkPeople, peopleFeature } from './better-auth/organizations/people-options'
import { Hono, type HonoRequest } from 'hono'
import type { ForeignKey } from './blocking-constraints'
import type { UpgradeWebSocket } from 'hono/ws'
import type { JWTPayload } from 'jose'
import { accountPage, accountPageName, checkDialogs, checkPages, formPage, settingsResources, translationProblems, withSettingsFields, type DocumentModel, type LayoutNode, type ShellSource, type Translations, actionReads } from '@protobase/layout'
import type { Db } from '@protobase/query'
import type { BottomBarSource, FormSource, FormTemplateDefinition, UserMenuSource } from '@protobase/schema'
import { consentPath, guestCallsPath, socketTicketsPath, strongSignInPath, syncStatusPath, ringsPath, statusPath, workflowRunsPath, workflowTypesPath, withLookups } from '@protobase/schema/internal'
import { aiModel } from './ai/ai-model'
import { hasAiActions, hasAiFields } from './ai/ai-fields'
import { fillHook } from './ai/fill-hook'
import { fillJob } from './ai/fill-job'
import { assistantSettings } from './assistant/assistant-settings'
import { builtInAssistant } from './assistant/built-in-assistant'
import { assistantRecords } from './assistant/records'
import { consoleAuditQueue } from './audit/console-queue'
import { apiCors, readCorsOrigins, withMobileOrigins } from './api-cors'
import type { MobileConfig } from './mobile-config'
import type { AppIdentity } from './app-identity'
import type { AppIcons } from './web-app/app-icons'
import { apiKeySettings } from './api-keys/api-key-settings'
import { apiKeyCaller } from './api-keys/resolve-caller'
import { withSupabaseCallers } from './api-keys/caller-session'
import { jwtVerifier } from './auth/jwt'
import { unauthorized } from './problem'
import { broadcastApi } from './realtime/broadcast-api'
import { channelAccess } from './realtime/channel-access'
import { realtimeHubs } from './realtime/realtime-hubs'
import { channelRoutes } from './channels/channel-routes'
import { channelSender } from './channels/channel-sender'
import { databaseSends } from './channels/database-sends'
import { startRealtimePrune } from './realtime/realtime-prune'
import { relayed, sqlSends, type RealtimeOptions } from './realtime/relay/realtime-options'
import { restRoutes } from './rest/rest-routes'
import { storageRoutes } from './storage/storage-routes'
import { shownAppName } from './app-name'
import { authStoreTables } from './better-auth/auth-tables'
import { authBasePath, type AdminAuth } from './better-auth/create-auth'
import { answerInOrganization, sessionActiveOrganization } from './organization-scope/auth-request-organization'
import { deviceProvider } from './better-auth/openid-provider/device-access'
import { mcpDiscovery } from './better-auth/mcp/discovery-routes'
import { mcpAuthenticator } from './mcp/mcp-authenticator'
import { mcpToolContext } from './mcp/mcp-context'
import { checkAdditionalPath, reservedMcpPaths } from './better-auth/mcp/reserved-paths'
import type { mcpEndpoint } from './mcp/mcp-endpoint'
import type { mcpHandler } from './mcp/mcp-handler'
import { configuredMcpRoutes, matchMcpRoute } from './mcp/mcp-routes'
import { mcpToolProviders } from './mcp/tool-providers'
import { mcpTools } from './mcp/mcp-tools'
import { mcpServerInstructions } from './mcp/mcp-server-instructions'
import { customStepInstructions, workflowInstructions } from './workflows/mcp/workflow-instructions'
import { checkFlows, dialogOpeners } from './check-flows'
import { expandConfigTrees } from './named-trees'
import { checkAppShell } from './shell/check-app-shell'
import { checkPageActions } from './no-record-actions/page-actions'
import { checkSessionFacts } from './shell/check-session-facts'
import { checkLinkHrefs } from './link-hrefs'
import { checkChangeRules } from './view-change-rules'
import { signInActions } from './shell/sign-in-actions'
import { checkBlockActions } from './no-record-actions/block-actions'
import { joinShells, shellTrees } from './shell/join-shells'
import { statusSignIn } from './shell/status-sign-in'
import { checkedFacts, type SessionFact } from './shell/session-facts'
import { checkMcpWrites, rolesWithoutApproval } from './mcp/mcp-writes'
import { withoutSessionTokens } from './better-auth/without-session-tokens'
import { webauthnPath } from './better-auth/origins'
import { organizationRoutes } from './better-auth/organizations/admin-routes'
import { statusRoute } from './better-auth/status-route'
import { betterAuthSessionToken } from './better-auth/session-token'
import { goTrueTokens } from './gotrue/access-tokens'
import { goTruePath } from './gotrue/keys'
import { realtimePath, relayJoinPath, restPath, storagePath, supabaseFunctionsPath, supabasePath } from './supabase-paths'
import { goTrueRoutes } from './gotrue/routes'
import { wakeDispatch } from './changes/actor'
import { capturedBy } from './changes/capture-sql'
import type { ResourceChange } from './changes/resource-change'
import { createDerived } from './derived/derived-values'
import { setRunningEffects } from './effects/current-effects'
import { createEffects } from './effects/effects-runtime'
import { adminIds } from './sync/admin-ids'
import { syncStatusRoutes } from './sync/status-routes'
import { usersByEmail } from './sync/users-by-email'
import { hasSync } from './jobs/has-jobs'
import { createSync } from './sync/sync-runtime'
import type { DerivedCompute } from './derived/run-derived'
import { changesSchema, type EventsOptions } from './changes/events-options'
import { appOrigin } from './comments/app-origin'
import { betterAuthCommentUsers, type CommentUsers } from './comments/comment-users'
import { mentionJob } from './comments/mention-job'
import { betterAuthActorNames } from './history/actor-names'
import { historyDays, type HistoryOptions } from './history/options'
import { pruneHistoryJob } from './history/prune-history'
import { bucketsRefreshJob } from './computed/buckets-job'
import { hasBuckets } from './computed/buckets-targets'
import { createWebhooks } from './webhooks/webhooks'
import { webhookTable } from './webhooks/table/webhook-table'
import { subscriptionUrlCheck, subscriptionWriteCheck } from './webhooks/table/validate-hook'
import type { WebhooksOptions } from './webhooks/table/options'
import { workflowEngine } from './workflows/workflow-engine'
import { workflowTraceRoute } from './workflows/workflow-trace-route'
import { workflowTypesRoute } from './workflows/workflow-types-route'
import { hooksBase } from './workflows/hooks/hook-paths'
import { checkGoLive, mayIssueWebhook } from './workflows/hooks/create-workflow'
import { issueWebhook } from './workflows/hooks/issue-webhook'
import type { WorkflowsOptions } from './workflows/options'
import type { NotificationsOptions } from './notifications/options'
import { announceCalls } from './calls/announce-calls'
import type { CallsOptions } from './calls/calls-options'
import { callsService } from './calls/calls-service'
import { ringRoutes } from './calls/ring-routes'
import { guestRoutes } from './calls/guest-routes'
import { getIP } from 'better-auth/api'
import { organizationGuestsRoute } from './calls/organization-guests-route'
import { organizationRole } from './better-auth/organizations/organization-role'
import { appScope } from './organization-scope/app-scope'
import { deviceStore, removeDevicesWithUsers } from './notifications/device-store-of'
import { historyStore, removeHistoryWithUsers } from './notifications/history-store-of'
import { historyRoutes } from './notifications/history-routes'
import { devicesPath, historyPath } from './notifications/paths'
import { deviceRoutes } from './notifications/routes'
import { notificationSenders, webPushKey } from './notifications/senders-of'
import { pushJob } from './notifications/push-job'
import { onDoNotDisturb } from './status/do-not-disturb'
import type { StatusTables } from './status/status-store'
import { checkStatusAuth, statusNames, type StatusOptions } from './status/options'
import { statusRoutes } from './status/routes'
import { strongSignInRoutes } from './strong-sign-in-route'
import { socketTicketRoutes } from './functions/socket-ticket-route'
import { consentCaller, consentRoutes, type ConsentSource } from './consent/consent-routes'
import { remoteConsent } from './consent/remote-consent'
import { appRelaySettings } from './relay/relay-switch'
import { appRelayChannels } from './relay/realtime-channels'
import { idleRelayJobs } from './relay/relay-jobs'
import { relayRuntime } from './relay/relay-runtime'
import { appSessionEnd } from './relay/session-end'
import { liveTokens } from './live/token/live-tokens'
import { liveRefresh } from './live/refresh/live-refresh'
import { pageNotices } from './live/page-notices'
import { relayPresencePath } from './relay/presence-model'
import { relayTicketPath } from './relay/ticket-route'
import { typingViewErrors } from './relay/typing-views'
import { liveSessions } from './better-auth/live-sessions'
import { mailSenderUse } from './personal-mail/mail-sender-use'
import type { SubscriptionDefinition } from './webhooks/subscription'
import { visitorsBrowse, withAnonymous } from './anonymous'
import { checkBottomBars, checkShell } from './check-shell'
import { checkOwnerFields } from './check-owners'
import { checkActionCapabilities } from './check-action-capabilities'
import { checkAllOrganizations, checkRoleLimits, checkWithoutOrganization } from './check-roles'
import { checkBuckets } from './check-buckets'
import { checkParents, parentWarnings } from './check-parents'
import { checkLookups } from './check-lookups'
import { checkLiveReads } from './check-live-reads'
import { checkPositionAfter } from './check-position-after'
import { checkRecordBlocks } from './view-blocks'
import { checkNavRows } from './view-nav-row'
import { checkDragFunctions } from './view-drag-functions'
import { checkTreeClasses, configTrees } from './check-tree-classes'
import { checkCardTrees, withDefaultCardTrees } from './view-card-trees'
import { checkListPages, withDefaultListPages } from './view-list-pages'
import { checkRecordPages, withDefaultRecordPages } from './view-record-pages'
import { checkCreatePages } from './view-create-page'
import { blockTrees } from './meta-texts'
import { configureTemplates, type MailTemplate } from './mail/template/define-template'
import { checkViews } from './check-views'
import { createErrorHandler } from './error-handler'
import { checkLabelProblems } from './check-labels'
import { defaultStatementTimeoutMs } from './statement-timeout'
import { batchLimit } from './batch/batch-limit'
import { browserReportingSettings } from './error-reporting/browser-reporting-settings'
import type { FilesOptions } from './files/options'
import { fileRoutes } from './files/routes'
import type { Difficulty } from './forms/challenge'
import { formRoutes } from './forms/routes'
import { createLimiter } from './limits/limiter'
import { createSingleUse } from './limits/single-use'
import { currentSecret } from './better-auth/current-secret'
import { withoutAppPlugins } from './better-auth/store/store-db'
import { mayBeId } from './better-auth/store/store-reads'
import { createFormsRuntime } from './forms/runtime'
import { loadSharp, sharpLookup } from './files/load-sharp'
import { createFilesRuntime } from './files/runtime'
import { fieldDecrypter } from './encryption/decrypt-field'
import { createEncryptionRuntime } from './encryption/runtime'
import { toApiFunction, type FunctionSource } from './functions/define-function'
import { callerRecords, targetRecords } from './functions/records'
import { callerDocuments } from './documents/render-document'
import { parseCapability } from '@protobase/schema/internal'
import { grantPath } from './record-grants/path'
import { grantRoutes } from './record-grants/routes'
import { functionGate, shownGate, type FunctionAccess } from './functions/function-gate'
import { checkFunctionPicks } from './functions/input-picks'
import { checkRelationPicks, notOffered } from './picks'
import { functionRoutes, noPersonalMail } from './functions/routes'
import { socketTicketUseSeconds } from './functions/socket-ticket'
import { functionCalls } from './functions/function-calls'
import { supabaseFunctionRoutes } from './functions/supabase-routes'
import { refuseSupabaseFunctions } from './supabase-api/refuse-supabase-functions'
import { supabaseApiSettings } from './supabase-api/supabase-api-settings'
import { apiOff, noApiKey, unservedRoutes } from './supabase-api/unserved-routes'
import { upgradeAuthenticator } from './functions/upgrade-caller'
import { localeSetting } from './locale/locale-option'
import { acceptedTags, requestLocale } from './locale/request-locale'
import { mapSettings } from './maps/map-settings'
import { createMeta } from './meta'
import type { MetaFrame } from './meta-frames'
import { checkFrames } from './view-frames'
import { buildRegistry } from './registry'
import { builtInReaders } from './readers/built-in-readers'
import { betterAuthMemberNames } from './better-auth/organizations/member-names'
import type { ResourceSource } from './resource-source'
import { batchRoute } from './routes/batch'
import { collectionRoutes } from './routes/collection'
import { docsRoutes } from './routes/docs'
import { metaRoutes } from './routes/meta'
import { webManifestRoute } from './web-app/web-manifest-route'
import { mcpIcons } from './web-app/mcp-icons'
import { faviconPath } from './web-app/web-manifest'
import { readRunsOnNote } from './runs-on-note'
import { recordRoutes } from './routes/record'
import { runtimeUrl } from './runtime/runtime-settings'
import { firstAdminUrl } from './better-auth/first-admin-url'
import { applyServerPlugins } from './plugins/server/apply-server-plugins'
import { withPluginReaders } from './plugins/server/plugin-readers'
import type { EnabledServerPlugin } from './plugins/server/server-plugin'
import { checkSourceNames, sourceOptions } from './sources/source-settings'
import { createScanGuard } from './scan-guard'
import { defaultApiPath, type AdminOptions } from './admin-options'
import type { Deps } from './deps'
import type { ReplicaWatch } from './replica/watch-replica'
import type { Admin, AdminEnv, Authenticator, DialogSource, PageSource, Session, ViewSource } from './types'
import { checkDocuments } from './documents/check-documents'
import { withOpenLinks } from './documents/open-actions'
import { builtInResources } from './built-in-resources'
import { unsubscribeLinks, unsubscribePath, unsubscribeSecret } from './mail/unsubscribe/unsubscribe-links'
import { unsubscribeRoutes } from './mail/unsubscribe/unsubscribe-routes'
import { recordUnsubscribe } from './mail/unsubscribe/unsubscribe-store'
import { mailFeedbackPath } from './mail/feedback/feedback-routes'
import { mailFeedbackApp } from './mail/feedback/mail-feedback-app'
import { adminUserTables } from './user-tables/admin-user-tables'
import type { UserTableSources } from './user-tables/served-user-tables'
import type { JobDefinition } from './jobs/job-types'

export type CreateAdminInput = {
  resources: ResourceSource[]
  views?: ViewSource[]
  /**
   * The tables users add, from their definitions (`userTableResources`): one a resource here or a built-in names is left
   * out with a warning. `organizations`, by default whether `auth` has them, keeps each definition in its organization.
   */
  userTables?: UserTableSources & { organizations?: boolean }
  /** The `userMenu(...)` export of the config module: pages under the signed-in user in the sidebar. */
  userMenu?: UserMenuSource
  /** The `bottomBar(...)` exports of the config module, in order: tabs on phones for the roles each names. */
  bottomBars?: BottomBarSource[]
  /** The `shell(...)` export of the config module: trees in the top bar and a banner, the app's own actions, and sign-in options. */
  shell?: ShellSource
  /** Facts worked out from each session, which conditions read as `@session.<name>`, by name (see `SessionFact`). */
  sessionFacts?: Record<string, SessionFact>
  /** Composed pages (`page()` from @protobase/layout), served by /meta and checked against the resources here. */
  pages?: PageSource[]
  /** Dialog layouts (`dialog()` from @protobase/layout) that flow actions open, served by /meta and checked against the resources of the flows here. */
  dialogs?: DialogSource[]
  /** The app's own texts in each of its languages (`translations(...)` from @protobase/layout), which `<Trans>` elements and labels read. */
  translations?: Translations
  /** The app's email templates (`defineTemplate(...)` exported from the config), which the workflow step `Send email` sends. */
  templates?: MailTemplate<object>[]
  /** The app's documents (`document()` exported from the config), served at `<api>/<resource>/<key>/<name>` and checked here. */
  documents?: Array<{ toModel(): DocumentModel }>
  /** The renderers of the documents, each the default export of a package of `documents.renderers` (`DocumentRenderer`). */
  documentRenderers?: unknown[]
  db: Db
  authenticate: Authenticator
  /** A Better Auth instance (see `createAuth`): its handler is mounted at `/api/auth`. */
  auth?: AdminAuth
  /** API functions of the app's own, each served at `<systemPath>/functions/<name>` (see `defineFunction`). */
  functions?: Record<string, FunctionSource>
  /** The app's secret (`secret`): it signs public forms' bot checks, and upload tickets unless `files.secret` names another. */
  secret?: string
  /** Where file fields keep their bytes (see `FilesOptions`). */
  files?: FilesOptions
  /** The app's folder, where sharp is looked up before the working directory, such as its bundle's. */
  root?: string
  /** Where the changes that resources' events are raised from are captured (see `EventsOptions`). */
  events?: EventsOptions
  /** How long the history of resources with `.history()` is kept (see `HistoryOptions`). */
  history?: HistoryOptions
  /** The app's jobs (see `defineJob`): with any, or a resource with events, history or comments, admins get the failed jobs page (`failed_jobs`). */
  jobs?: JobDefinition[]
  /** Where the resources' events are delivered (`subscription(...)` exports of the config module). */
  subscriptions?: SubscriptionDefinition[]
  /** The compute function of each resource's derived value, by `<resource>.<name>` (see `.derived()`). */
  derived?: Record<string, DerivedCompute>
  /** The forms people fill in at `/-/forms/<name>` (`formTemplate(...)` exports of the config module). */
  formTemplates?: FormTemplateDefinition[]
  /** Where forms that live in the database are found (`formSource(...)` exports of the config module). */
  formSources?: FormSource[]
  /** Webhook subscriptions made in the admin app, from `webhooks: {}` (see `WebhooksOptions`). */
  webhooks?: WebhooksOptions
  /** Workflows made in the admin app and run on the app's jobs, from `workflows: {}` (see `WorkflowsOptions`). */
  workflows?: WorkflowsOptions
  /** How `/api/channels` is served: by one process or several, and whether SQL sends to channels (see `RealtimeOptions`). */
  realtime?: RealtimeOptions
  /** Each user's devices and the endpoints that register them, from `notifications: {}` (see `NotificationsOptions`). */
  notifications?: NotificationsOptions
  /** People's own status, from `status: {}` (see `StatusOptions`): it needs `auth` with organizations. */
  status?: StatusOptions
  /**
   * The one-click unsubscribe of bulk mail, from `unsubscribe: true`: its links on `appUrl`, the app's public URL,
   * signed with the app's `secret`, the endpoint they open, and Unsubscribes for admins. Jobs get the links as
   * `admin.unsubscribe`, for `startJobs`.
   */
  unsubscribe?: { appUrl: string }
  /**
   * `true`, from `mailFeedback: true`, takes the bounces and spam complaints of the mail the app sends at
   * `/api/mail/feedback/<provider>` as `mail_feedback` records, whose events are `bounced` and `complained`.
   */
  mailFeedback?: boolean
  /** The media server behind the calls functions admit members to with `calls.join` (see `CallsOptions`). */
  calls?: CallsOptions
  /**
   * The app's iOS and Android build (see `MobileConfig`): the API answers its Capacitor origins through CORS, and sign-in
   * at `/api/auth` trusts the Capacitor origin a request names, without CORS, as the app calls it through native HTTP.
   */
  mobile?: MobileConfig
  /** The app's colours, which its web manifest carries (see `AppIdentity`). */
  app?: AppIdentity
  /**
   * The icons the project has of its own, as `protobase build` and `protobase dev` find them beside its favicon: the
   * web manifest and the MCP server name its PNGs, and `/meta` the favicon when it is the project's, which the sidebar's logo draws.
   */
  icons?: AppIcons
  /**
   * The pages of the app's frame elements, by name, as `protobase build` writes them: each one's path on the app's
   * origin and SHA-256, which `/meta` names to the callers whose pages draw the frame. Without it, as in development,
   * each frame's page is the one `protobase dev` serves.
   */
  frames?: Record<string, MetaFrame>
  /**
   * The server plugins the app runs with (see `defineServerPlugin`), in order, each with its settings: what they add
   * joins the config before anything checks or serves it.
   */
  serverPlugins?: EnabledServerPlugin[]
  options?: AdminOptions
  /** @internal The proof-of-work range of public forms' bot checks, which tests make tiny. */
  formsDifficulty?: Difficulty
  /** @internal The users comments name, mention and mail, which tests fake; from `auth` otherwise. */
  commentUsers?: CommentUsers
  /** @internal Verifies a user's token on `/api/sb/rest/v1` and `/api/sb/storage/v1` and gives its claims, which tests fake; those `/api/sb/auth/v1` signs otherwise. */
  verifyToken?: (token: string) => Promise<JWTPayload>
  /**
   * The host's WebSocket upgrade, `@hono/node-server`'s `upgradeWebSocket`, the only one supported: function sockets use
   * its `ws` socket's send callback and `bufferedAmount`. With it, functions accept sockets and record channels are
   * served; without it, neither is.
   */
  upgradeWebSocket?: UpgradeWebSocket
  /**
   * The replication of the database when it is a read replica, which `/meta` names to everyone so the admin app says
   * its data is outdated while the replica is disconnected or far behind (see `watchReplica`).
   */
  replica?: ReplicaWatch
  /**
   * The live tokens' access id the database holds (`readLiveAccess`), read as the server starts: with the relay, every
   * live token carries it, and without it reads give none.
   */
  liveAccess?: string
  /**
   * The database's foreign keys that refuse a delete while rows point at the row (`blockingForeignKeys`), read once as
   * the server starts, since migrations change them before a version serves. With them, `/meta` names to each caller
   * what can keep a resource's records from being deleted; without them, it names nothing.
   */
  foreignKeys?: ForeignKey[]
}

// The roles a user can hold, from the auth instance and `defineRoles`; unknown when the app declares neither.
const declaredRoles = (auth: AdminAuth | undefined, roles: AdminOptions['roles']) => {
  const names = [...(auth?.roles ?? []), ...Object.keys(roles?.definitions ?? {})]
  return names.length > 0 ? [...new Set(names)] : undefined
}

/** The admin REST API as a Hono app. It uses only Web APIs, so it runs on Node, Workers and anywhere else Hono does. */
export const createAdmin = ({ resources: appResources, views: appViews = [], userTables, pages: appPages = [], dialogs: appDialogs = [], translations, templates = [], documents = [], documentRenderers = [], userMenu, bottomBars = [], shell: appShell, sessionFacts: appFacts = {}, db, authenticate, auth, functions: appFunctions = {}, secret, files: filesOptions, root, events, history: historyOptions, jobs = [], subscriptions = [], formTemplates = [], formSources = [], derived: computes = {}, webhooks: webhooksOptions, workflows: workflowsOptions, realtime, notifications, status, unsubscribe, mailFeedback = false, calls, mobile, app: identity, icons, frames, serverPlugins = [], options = {}, formsDifficulty, commentUsers: givenCommentUsers, verifyToken, upgradeWebSocket, replica, liveAccess, foreignKeys }: CreateAdminInput): Admin => {
  const basePath = options.basePath ?? defaultApiPath
  // Events are delivered, history kept, mentions mailed, AI fields filled and notifications sent by jobs, whose failures the page lists too.
  // Admins list the history as Activity and every comment as Comments.
  const appModels = appResources.map((resource) => resource.toModel())
  const withComments = appModels.some((model) => model.comments)
  const withAiFields = hasAiFields(appModels)
  const withHistory = appModels.some((model) => model.history)
  const changes = changesSchema(events)
  const days = historyDays(historyOptions)
  const servedAt = auth?.origins[0] ?? options.origin?.replace(/\/+$/, '')
  const builtIn = builtInResources({ models: appModels, jobs, notifications, webhooks: webhooksOptions, workflows: workflowsOptions, realtime, openIdProvider: auth?.openIdProvider, senderVerification: Boolean(auth?.senderVerificationJobs.length), unsubscribe: unsubscribe !== undefined, mailFeedback, ...(events && { events }), ...(auth && { names: betterAuthActorNames(auth) }), ...(servedAt !== undefined && { origin: servedAt }) })
  const served = adminUserTables(userTables, [...appModels, ...builtIn.resources.map((resource) => resource.toModel())].map((model) => model.name), options.roles !== undefined, userTables?.organizations ?? Boolean(auth?.organizations))
  for (const warning of served.warnings) console.warn(warning)
  const resources = [...appResources, ...builtIn.resources, ...served.resources]
  // What the server plugins add joins the app's own config here, before anything checks, plans or serves it
  const plugged = applyServerPlugins(
    { resources: resources.map((resource) => resource.toModel()), views: [...appViews, ...builtIn.views, ...served.views], pages: appPages, dialogs: appDialogs, functions: appFunctions, frames: Object.keys(frames ?? {}), sessionFacts: checkedFacts(appFacts) },
    serverPlugins,
    globalThis.process?.env ?? {},
  )
  const { views, pages, dialogs, functions } = plugged
  const commentUsers = withComments ? (givenCommentUsers ?? (auth && betterAuthCommentUsers(auth))) : undefined
  const mentions = withComments ? mentionJob(commentUsers, shownAppName(auth, globalThis.process?.env ?? {})) : undefined
  const ownViewModels = views.map((view) => view.toModel())
  const registry = buildRegistry(resources, withPluginReaders(builtInReaders(ownViewModels), plugged.readers))
  const section = auth?.mcp?.connectPageSection
  if (section && !Object.hasOwn(functions, section)) throw new Error(`auth.mcp.connectPageSection names an unknown function "${section}".`)
  if (section && options.mcp) {
    const { writes } = options.mcp
    if (typeof writes === 'boolean' || writes?.resources !== undefined) throw new Error('With auth.mcp.connectPageSection the built-in tools are off. Only rolesWithoutApproval can be set in mcpEndpoint.writes.')
  }
  const apiFunctions = Object.fromEntries(Object.entries(functions).map(([name, source]) => [name, toApiFunction(name, source)]))
  const declaredDocuments = documents.map((entry) => entry.toModel())
  const registryModels = Object.fromEntries(registry.entries.map((entry) => [entry.name, entry.model]))
  const declaredViews = withOpenLinks(ownViewModels, registryModels, declaredDocuments)
  const userMenuModel = userMenu?.toUserMenuModel()
  // The page named `account` is the signed-in person's own, at `/-/account` rather than beside the others; the standard
  // one when the app has none.
  const allPages = pages.map((entry) => entry.toModel())
  // The named trees the config uses are expanded before anything checks, plans or serves it
  const expanded = expandConfigTrees(
    {
      pages: allPages.filter((entry) => entry.name !== accountPageName),
      account: allPages.find((entry) => entry.name === accountPageName) ?? accountPage.toModel(),
      dialogs: dialogs.map((entry) => entry.toModel()),
      views: declaredViews,
      documents: declaredDocuments,
      forms: formTemplates.map(({ model }) => (model.layout ? { ...model, layout: formPage(model.layout as LayoutNode) } : model)),
      shell: joinShells([...(appShell ? [{ shell: appShell.toShellModel(), label: 'The app' }] : []), ...plugged.shells]),
    },
    Object.fromEntries(registry.entries.map((entry) => [entry.name, withLookups(entry.model)])),
    dialogOpeners(declaredViews),
  )
  const { pages: pageModels, account: accountModel, dialogs: dialogModels, views: expandedViews, documents: documentModels, forms: formModels = [], shell: shellModel } = expanded
  const viewModels = withDefaultRecordPages(withDefaultListPages(withDefaultCardTrees(expandedViews, registryModels)))
  checkShell(registry, viewModels, userMenuModel, pageModels.map((entry) => entry.name))
  const bottomBarModels = bottomBars.map((bar) => bar.toBottomBarModel())
  checkBottomBars(registry, bottomBarModels, pageModels.map((entry) => entry.name), declaredRoles(auth, options.roles))
  checkLookups(registry)
  checkViews(registry, viewModels, pageModels.map((entry) => entry.name))
  checkRoleLimits(registry, options.roles?.limits ?? [])
  checkAllOrganizations(registry, options.roles?.definitions ?? {})
  checkWithoutOrganization(registry)
  checkActionCapabilities(registry, options.roles?.definitions)
  checkBuckets(registry, options.roles?.definitions)
  checkOwnerFields(registry, authenticate.userIdType, auth)
  const mcpAuthenticate = mcpAuthenticator(authenticate, auth?.mcp, options.mcp)
  if (options.mcp) checkMcpWrites(registry, declaredRoles(auth, options.roles), options.mcp.writes)
  checkPositionAfter(registry)
  checkLiveReads(registry.entries.map((entry) => entry.model))
  checkParents(registry)
  checkRelationPicks(registry.entries.map((entry) => entry.model))
  for (const [name, fn] of Object.entries(apiFunctions)) checkFunctionPicks(name, fn.options, registry.find)
  for (const warning of parentWarnings(registry)) console.warn(warning)
  const resourceModels = Object.fromEntries(registry.entries.map((entry) => [entry.name, withLookups(entry.model)]))
  const formTrees = formModels.flatMap((form) => (form.layout ? [{ at: `Form template "${form.name}"`, tree: form.layout as LayoutNode }] : []))
  const publicFunctions = new Set(Object.entries(apiFunctions).flatMap(([name, fn]) => (fn.options.public ? [name] : [])))
  const pageCheck = {
    models: resourceModels,
    // A flow's switch step needs organizations to switch between
    organizations: Boolean(auth?.organizations),
    actions: (resource: string) => new Set(viewModels.filter((view) => view.resource === resource).flatMap((view) => view.actions.map((action) => action.name))),
    actionInputs: (resource: string, name: string) =>
      new Set(viewModels.filter((view) => view.resource === resource).flatMap((view) => view.actions.filter((action) => action.name === name).flatMap((action) => (action.inputs ?? []).map((input) => input.name)))),
    actionReads: (resource: string, name: string) => actionReads(viewModels.filter((view) => view.resource === resource).flatMap((view) => view.actions.filter((action) => action.name === name)), dialogModels),
    createPages: new Set(viewModels.filter((view) => view.create).map((view) => view.resource)),
    functions: new Set(Object.keys(apiFunctions)),
    picks: (name: string) => (apiFunctions[name] && 'picks' in apiFunctions[name].options ? apiFunctions[name].options.picks : undefined),
    reveals: (resource: string) => new Set(Object.keys(registry.entries.find((entry) => entry.name === resource)?.source.computedReveals ?? {})),
  }
  checkPages([...pageModels, accountModel], pageCheck)
  checkPageActions([...pageModels, accountModel], { ...pageCheck, dialogs: dialogModels, pages: new Set(pageModels.map((entry) => entry.name)), functions: pageCheck.functions })
  const openers = checkFlows(viewModels, { models: resourceModels, dialogs: dialogModels, functions: pageCheck.functions, pages: new Set(pageModels.map((entry) => entry.name)), createPages: pageCheck.createPages, organizations: pageCheck.organizations, picks: pageCheck.picks })
  checkDialogs(dialogModels, openers, { ...pageCheck, pages: new Set(pageModels.map((entry) => entry.name)) })
  checkChangeRules(viewModels, { models: resourceModels, functions: pageCheck.functions, pages: new Set(pageModels.map((entry) => entry.name)), createPages: pageCheck.createPages })
  checkBlockActions(viewModels, { ...pageCheck, dialogs: dialogModels, pages: new Set(pageModels.map((entry) => entry.name)), functions: pageCheck.functions })
  checkRecordBlocks(viewModels, { ...pageCheck, pages: new Set(pageModels.map((entry) => entry.name)) }, dialogModels)
  checkNavRows(viewModels, pageCheck)
  checkDragFunctions(viewModels, new Set(Object.keys(apiFunctions)))
  checkFrames({ views: viewModels, pages: [...pageModels, accountModel, ...shellTrees(shellModel)], dialogs: dialogModels }, { ...pageCheck, ...(frames && { built: new Set([...Object.keys(frames), ...Object.keys(plugged.frames)]) }) })
  checkTreeClasses(configTrees({ pages: [...pageModels, accountModel], dialogs: dialogModels, views: viewModels, forms: formModels, shell: shellModel }))
  for (const warning of checkAppShell(shellModel, { ...pageCheck, dialogs: dialogModels, pages: new Set(pageModels.map((entry) => entry.name)), publicFunctions })) console.warn(warning)
  checkLinkHrefs([...[...pageModels, accountModel].map((entry) => ({ at: `Page "${entry.name}"`, config: entry.tree })), ...dialogModels.map((entry) => ({ at: `Dialog "${entry.name}"`, config: entry.tree })), ...viewModels.map((view) => ({ at: `View "${view.resource}"`, config: view })), ...formTrees.map((entry) => ({ at: entry.at, config: entry.tree })), { at: 'The shell', config: shellModel }], { routes: new Set([...pageModels.map((entry) => entry.name), ...Object.keys(resourceModels)]), schemes: options.linkSchemes ?? [] })
  checkSessionFacts([...[...pageModels, accountModel].map((entry) => ({ at: `Page "${entry.name}"`, config: entry.tree })), ...dialogModels.map((entry) => ({ at: `Dialog "${entry.name}"`, config: entry.tree })), ...viewModels.map((view) => ({ at: `View "${view.resource}"`, config: view })), ...formTrees.map((entry) => ({ at: entry.at, config: entry.tree })), { at: 'The shell', config: shellModel }], new Set(Object.keys(plugged.sessionFacts)))
  checkCardTrees(viewModels, pageCheck)
  checkListPages(viewModels)
  checkRecordPages(viewModels, pageCheck)
  checkCreatePages(viewModels, { ...pageCheck, pages: new Set(pageModels.map((entry) => entry.name)) })
  const documentRegistry = documentModels.length > 0 ? checkDocuments(documentModels, resourceModels, documentRenderers) : undefined
  const textProblems = translationProblems(
    [...[...pageModels, accountModel].map((entry) => ({ at: `Page "${entry.name}"`, tree: entry.tree })), ...shellTrees(shellModel).map((entry) => ({ at: 'The shell', tree: entry.tree })), ...dialogModels.map((entry) => ({ at: `Dialog "${entry.name}"`, tree: entry.tree })), ...viewModels.flatMap((view) => blockTrees(view).map((tree) => ({ at: `View "${view.resource}" blocks`, tree }))), ...formTrees],
    translations,
  )
  if (textProblems.length > 0) throw new Error(`The app's texts do not cover its layouts:\n${textProblems.map((problem) => `  - ${problem}`).join('\n')}`)
  const labelProblems = checkLabelProblems(registry.entries.map((entry) => entry.model), translations)
  if (labelProblems.length > 0) throw new Error(`The labels of the database checks ask for values the app cannot give:\n${labelProblems.map((problem) => `  - ${problem}`).join('\n')}`)
  const singleUse = () => createSingleUse()(withoutAppPlugins(db, 'the single-use keys of every organization are in one table'))
  const forms = createFormsRuntime({ registry, templates: formModels, sources: formSources, views: viewModels, limits: options.roles?.limits ?? [], check: { ...pageCheck, pages: new Set(pageModels.map((entry) => entry.name)), publicFunctions }, env: globalThis.process?.env ?? {}, used: singleUse, ...(secret && { secret }), ...(formsDifficulty && { difficulty: formsDifficulty }) })
  const systemPath = basePath.slice(0, basePath.lastIndexOf('/'))
  if (auth?.mcp && !reservedMcpPaths.includes(systemPath)) {
    const prefix = systemPath || basePath
    for (const resource of auth.mcp.resources.slice(1)) checkAdditionalPath(new URL(resource), [prefix])
  }
  const assistant = assistantSettings(options.assistant, globalThis.process?.env ?? {})
  const runtime = runtimeUrl(options.runtime, globalThis.process?.env ?? {})
  const firstAdmin = firstAdminUrl(globalThis.process?.env ?? {})
  const runsOnNote = readRunsOnNote(globalThis.process?.env ?? {})
  const signInStatus = statusSignIn(shellModel.signIn, systemPath, signInActions(shellModel, dialogModels, new Set(Object.entries(apiFunctions).flatMap(([name, fn]) => (fn.options.public ? [name] : [])))))
  // The admin app's, which `/meta` names; the server's own reporting is the host's (`errorReportingSettings`)
  const errorReporting = browserReportingSettings(options.errorReporting, globalThis.process?.env ?? {})
  const maps = mapSettings(options.maps, globalThis.process?.env ?? {})
  // At startup, so a wrong VAPID or APNs variable stops the server; the sending code calls them through these.
  const senders = notifications ? notificationSenders(notifications, globalThis.process?.env ?? {}, mobile) : []
  if (status) checkStatusAuth(auth)
  // The tables whose rows belong to one organization, which the app's functions and jobs see only one organization of.
  // Jobs get the tables alone: a job works in the organization it was enqueued in, and one enqueued in none sees none
  // of their rows, while organizations are off after being on too, as with them on.
  const scope = appScope({ organizations: Boolean(auth?.organizations), names: auth?.names, ...(auth && { pinned: auth.pinnedOrganization }) })
  const organizationScope = async () => (await scope()).tables
  const appPeople = auth?.appPeople
  const verifyPeople = checkPeople(!auth?.organizations ? peopleFeature(ownViewModels, realtime?.relay?.channels, status, auth && calls) : undefined, appPeople)
  const statusTables: StatusTables | undefined = status && auth && {
    statuses: statusNames(status),
    acceptsId: appPeople?.acceptsId ?? ((id: string) => mayBeId(auth.options, id)),
    ...(appPeople ? { people: appPeople } : { members: auth.names.table('member') }),
  }
  const muted = statusTables && ((db: Db, ids: readonly string[]) => onDoNotDisturb(db, statusTables.statuses, ids))
  const pushKey = webPushKey(senders)
  const locale = localeSetting(options.locale)
  configureTemplates({ ...(locale && { locale }) })
  const sources = sourceOptions(options.sources, globalThis.process?.env ?? {})
  checkSourceNames(sources, { resources: registry.entries.map((entry) => entry.name), pages: pageModels.map((entry) => entry.name) })
  const apiKeys = apiKeySettings(options.apiKeys, globalThis.process?.env ?? {})
  // `/api/sb` serves only when the config turns it on: the keys alone, which a platform may set for every app, do not.
  const supabaseApi = supabaseApiSettings(options.supabaseApi)
  const servesKeys = Boolean(supabaseApi && (apiKeys.publishable || apiKeys.secret))
  const encryption = createEncryptionRuntime({ models: registry.entries.map((entry) => entry.model), env: globalThis.process?.env ?? {} })
  const fileModels = registry.entries.map((entry) => entry.model)
  const sharp = loadSharp(fileModels, sharpLookup(root))
  const files = createFilesRuntime({ ...(filesOptions && { options: filesOptions }), ...(secret && { secret }), env: globalThis.process?.env ?? {}, models: fileModels, systemPath, storage: servesKeys, ...(sharp && { sharp }) })
  const table = webhooksOptions && webhookTable(webhooksOptions, auth)
  const engine = workflowsOptions && workflowEngine(workflowsOptions, () => deps, auth, locale, templates)
  // AI fields and actions call the assistant's model; without a key they fail when used, and dev and serve stop at startup (see `checkAi`)
  const withAi = withAiFields || hasAiActions(viewModels)
  const model = withAi ? aiModel(options.assistant, globalThis.process?.env ?? {}) : undefined
  const fill = withAiFields ? fillJob(() => deps) : undefined
  const accessOptions = { ...(options.roles && { roles: options.roles }), ...(options.defaultAccess && { defaultAccess: options.defaultAccess }) }
  const grants = registry.entries.filter((entry) => entry.model.recordGrants)
  if (grants.length && !auth?.organizations) throw new Error('recordGrants requires auth.organizations enabled. A grant belongs to an organization membership.')
  if (grants.length && !options.roles?.holds) throw new Error('recordGrants requires roles from defineRoles')
  for (const entry of grants) grantPath(entry, registry.find)
  const grantNames = grants.length ? auth!.names : undefined
  const functionAccess: FunctionAccess = { ...accessOptions, findResource: registry.find, notOffered: (session, picks, keys) => notOffered(deps, session, picks, keys), ...(grantNames && { grantNames, targetRecords: (session, trx) => targetRecords(deps, session, trx) }) }
  const relayApp = { views: viewModels, models: appModels, signIn: Boolean(auth) }
  const relaySettings = appRelaySettings(realtime?.relay, globalThis.process?.env ?? {}, relayApp, (line) => console.log(line))
  // A list or record read of a live resource gives a live token on `Prefer: live` once the relay is set, which holds its
  // key, and the database holds an access id, which ends the token once a release changes the config code.
  const tokens = relaySettings && liveTokens({ app: relaySettings.app, ticketKey: relaySettings.ticketKey, access: liveAccess, members: Object.values(relaySettings.channels).some((channel) => channel.members) ? auth?.names : undefined, sessionEnd: appSessionEnd(auth), keyTypesOf: (name) => registry.find(name)?.keyTypes })
  const deps: Deps = {
    db,
    formNames: new Set(formModels.map(({ name }) => name)),
    limiter: createLimiter(() => withoutAppPlugins(db, 'the rate limits count every organization in one table')),
    registry,
    views: viewModels,
    pages: pageModels.map((entry) => withSettingsFields(entry, resourceModels)),
    dialogs: dialogModels.map((dialog) => ({ dialog, resources: openers.get(dialog.name) ?? [] })),
    account: withSettingsFields(accountModel, resourceModels),
    ...(frames && { frames }),
    ...(Object.keys(plugged.frames).length > 0 && { pluginFrames: plugged.frames }),
    ...(userMenuModel && { userMenu: userMenuModel }),
    bottomBars: bottomBarModels,
    shell: shellModel,
    sessionFacts: plugged.sessionFacts,
    basePath,
    systemPath,
    statementTimeoutMs: options.statementTimeoutMs ?? defaultStatementTimeoutMs,
    maxBatchOperations: batchLimit(options.maxBatchOperations),
    ...(foreignKeys && { foreignKeys }),
    guard: createScanGuard(db, options.scanGuard),
    hooks: [...(options.writeHooks ?? []), ...served.hooks, ...(table ? [subscriptionWriteCheck(registry.entries.map((entry) => entry.model))] : []), ...(engine?.hooks ?? []), ...(fill ? [fillHook(() => deps, fill)] : [])],
    writeChecks: [...(table?.checkUrl ? [subscriptionUrlCheck(table.checkUrl)] : []), ...(engine?.writeChecks ?? [])],
    audit: options.audit ?? consoleAuditQueue(),
    ...(appPeople && { appPeople }),
    ...(appPeople && realtime?.relay?.presence && { peoplePresence: realtime.relay.presence.resource }),
    ...(auth?.organizations && { memberNames: betterAuthMemberNames(auth) }),
    report: options.onUnhandledError ?? ((error: unknown) => console.error(error)),
    accessOptions,
    ...(grantNames && {
      grantNames,
      targets: new Map(Object.entries(apiFunctions).flatMap(([name, { options }]) =>
        !options.public && options.target ? [[name, { ...parseCapability(options.capability!), target: options.target }] as const] : [])),
    }),
    functionGates: Object.fromEntries(Object.entries(apiFunctions).map(([name, fn]) => [name, shownGate(functionGate(name, fn.options, functionAccess), fn.options)])),
    settingsResources: settingsResources([...pageModels, accountModel]),
    rowPermissions: (resource: string) => (typeof options.rowPermissions === 'object' ? !options.rowPermissions.except.includes(resource) : options.rowPermissions !== false),
    ...(assistant && { assistant: assistant.kind === 'external' ? assistant.url : `${systemPath}/assistant` }),
    ...(runtime && { runtime }),
    ...(errorReporting && { errorReporting }),
    ...(options.linkSchemes && { linkSchemes: options.linkSchemes }),
    ...(auth?.analytics && { analytics: auth.analytics }),
    ...(maps && { maps }),
    ...(notifications && notifications.ui !== false && { bell: true }),
    ...(pushKey && { webPushKey: pushKey }),
    ...(statusTables && { status: true }),
    ...(replica && { replica }),
    ...(locale && { locale }),
    ...(translations && { translations }),
    templates,
    sources,
    ...(files && { files }),
    ...(encryption && { encryption }),
    ...(appModels.some(capturedBy(appModels)) && { actorSetting: `${changes}.actor` }),
    ...(withHistory && { history: { schema: changes, ...(auth && { actorNames: betterAuthActorNames(auth) }) } }),
    ...(mentions && { comments: { ...(commentUsers && { users: commentUsers }), mentionJob: mentions, appOrigin: appOrigin(auth?.origins ?? []) } }),
    ...(withAi && { ai: { ...(model && { model }), ...(options.onUnhandledError && { report: options.onUnhandledError }) } }),
    ...(auth && auth.personalMailOn && { mailSenders: (userId: string, organizationId?: string | null) => auth.personalMailer(userId, organizationId).senders() }),
    ...(calls && {
      calls: callsService(() => deps, calls, {
        tellRings: (ringDb: Db, userIds: readonly string[]) => personPages.rings(ringDb, userIds),
        announce: (callsDb, record) => recordCalls(callsDb, record),
        notifications: Boolean(notifications),
        organizations: Boolean(auth?.organizations),
        ...(appPeople && { people: appPeople }),
        ...(auth?.origins[0] && { origin: auth.origins[0] }),
        ...(muted && { doNotDisturb: muted }),
      }),
    }),
    ...(tokens && { liveTokens: tokens }),
    ...(documentRegistry && { documents: documentRegistry }),
  }

  const relay = relaySettings && relayRuntime(relaySettings, auth, deps, changes)
  // A person's pages hear that their access or rings changed on the relay's `people` channel; without the relay, on their poll.
  const personPages = pageNotices(relay ? relay.tellPeople : undefined)
  // A record's readers hear its calls changed on its relay channel, or on its own channel without the relay.
  const recordCalls = announceCalls(relay?.announceCalls, () => channels)
  // Sign-outs queue the close of their sockets once the app's database has the relay's trigger, the relay on or not.
  const relayJobList = relay ? relay.jobs : appRelayChannels(realtime?.relay, relayApp) ? idleRelayJobs(Boolean(appPeople)) : []
  const typingErrors = typingViewErrors(viewModels, relaySettings && new Set(Object.keys(relaySettings.channels)))
  if (typingErrors.length > 0) throw new Error(typingErrors.join('\n'))

  // Removing a From address, or disconnecting its mailbox, waits until no record holds it.
  if (auth) auth.mailSenderUse.set(mailSenderUse(db, registry.entries))

  // The tabs end in the name the app signs in and mails as, which the installed app is called too.
  const appName = shownAppName(auth, globalThis.process?.env ?? {})
  const appIcon = icons?.favicon ? faviconPath : undefined
  const meta = createMeta(deps, appName, appIcon, relay?.meta)
  const onError = createErrorHandler(options.onUnhandledError, deps.statementTimeoutMs)
  // Every response of the resources API and of the system endpoints names the models version; every request needs a
  // token, but one to the resources API or `/meta` when the project has an anonymous role.
  const guarded = (routes: (app: Hono<AdminEnv>) => void, caller: Authenticator = authenticate) => {
    const app = new Hono<AdminEnv>()
    app.onError(onError)
    app.use('*', async (c, next) => {
      await next()
      c.res.headers.set('X-Meta-Version', await meta.version(c.get('session')?.user.roles ?? [], acceptedTags(c.req.header('accept-language') ?? '')))
    })
    app.use('*', async (c, next) => {
      c.set('session', await caller(c.req.raw))
      await next()
    })
    routes(app)
    return app
  }
  // `/api/v1/*` is only resources, so a table may be called `meta` or `docs`; the system endpoints live beside it.
  const api = guarded((app) => {
    app.route('/', collectionRoutes(deps))
    app.route('/', recordRoutes(deps))
  }, withAnonymous(authenticate, options.roles))
  const system = guarded((app) => {
    if (grantNames) app.route('/record-grants', grantRoutes(deps, personPages.refresh))
    app.route('/', docsRoutes(deps, appName, apiFunctions))
  })
  // `/meta` tells anonymous visitors what they may read, for the admin app they browse without signing in.
  const metaApp = guarded((app) => {
    app.route('/', metaRoutes(meta))
  }, withAnonymous(authenticate, options.roles))

  const app = new Hono<AdminEnv>()
  app.onError(onError)
  const corsOrigins = withMobileOrigins(options.cors ?? readCorsOrigins(globalThis.process?.env ?? {}), Boolean(mobile))
  const ownOrigins = auth?.origins ?? []
  if (corsOrigins !== undefined || ownOrigins.length > 1) {
    // Better Auth checks origins itself, and a function with its own `cors` answers for itself.
    const answering = [authBasePath, ...Object.entries(apiFunctions).filter(([, fn]) => fn.options.cors).flatMap(([name]) => [`${systemPath}/functions/${name}`, `${supabaseFunctionsPath}/${name}`])]
    const skip = (request: HonoRequest) =>
      answering.some((prefix) => request.path === prefix || request.path.startsWith(`${prefix}/`)) ||
      Boolean(auth?.mcp && matchMcpRoute(auth.mcp, request, options.mcp === false))
    const cors = apiCors({ own: ownOrigins, allowed: corsOrigins ?? [], skip })
    app.use(`${systemPath}/*`, cors)
    // supabase-js on the app's other origins, or another website, calls `/api/sb` too, and reads why it is not served.
    if (!supabasePath.startsWith(`${systemPath}/`)) app.use(`${supabasePath}/*`, cors)
  }
  if (auth) {
    app.route(authBasePath, statusRoute(auth, { recordGrants: grants.some(({ model }) => model.recordGrants!.actions.length > 0), anonymous: visitorsBrowse(options.roles), ...(locale && { locale }), ...(firstAdmin && { firstAdminUrl: firstAdmin }), appName, ...(appIcon && { appIcon }), runsOnNote, ...(signInStatus && { signIn: signInStatus }) }))
    if (auth.organizations) app.route(authBasePath, organizationRoutes({ auth, audit: deps.audit, registry, db, mobile: Boolean(mobile) }))
    if (auth.mcp || auth.openIdProvider) mcpDiscovery(app, auth)
    // With organizations, each request's sign-in queries keep to the organization it works in.
    const handler = mobile ? auth.handleMobile : auth.handler
    const answer = auth.organizations ? answerInOrganization(handler, sessionActiveOrganization(auth)) : handler
    app.on(['GET', 'POST'], `${authBasePath}/*`, async (c) => withoutSessionTokens(c.req.raw, await answer(c.req.raw)))
    // The same sign-in for supabase-js and @supabase/ssr, at the address and in the shape of Supabase's.
    if (supabaseApi) app.route(goTruePath, goTrueRoutes(auth))
    // On several origins, each says which origins may use the app's passkeys: all of them (Related Origin Requests).
    if (auth.origins.length > 1) app.get(webauthnPath, (c) => c.json({ origins: auth.origins }))
  }
  if (assistant?.kind === 'built-in') {
    const tools = options.assistant ? options.assistant.tools : undefined
    const records = (session: Session) => assistantRecords(deps, session)
    app.route(`${systemPath}/assistant`, builtInAssistant({ model: assistant.model, ...(options.assistant && options.assistant.checkEveryMs !== undefined && { checkEveryMs: options.assistant.checkEveryMs }), db, meta, authenticate, tools, records, report: options.onUnhandledError }))
  }
  const { report } = deps
  const provider = deviceProvider(auth)
  // Before the system endpoints, which want an app token for everything under them
  if (auth?.mcp && options.mcp === false) {
    configuredMcpRoutes(app, auth.mcp)
  } else if (auth?.mcp && mcpAuthenticate) {
    const writes = (options.mcp !== false && options.mcp?.writes) || false
    const commented = registry.entries.filter((entry) => entry.model.comments).map((entry) => entry.name)
    const ownOnly = Boolean(section)
    const tools = mcpTools({ ownOnly, sessionFacts: plugged.sessionFacts, writes, commented, ...(engine && { workflows: { ...engine.types, ...(engine.customTypes && { customTypes: engine.customTypes }), readTrace: engine.readTrace, listConnections: auth.connections.list, issueWebhook: (session, id, secret) => issueWebhook(engine.issue, session, id, { ...(secret !== undefined && { secret }), origin: new URL(auth.mcp!.resource).origin }), checkGoLive: (trigger, live) => checkGoLive(engine.issue.webhooks, trigger, live), mayIssueWebhook: (session) => mayIssueWebhook(engine.issue, session), answerTask: engine.answerTask, ...(engine.customSteps && { customSteps: { ...engine.customSteps, register: (session, id) => engine.customSteps!.register(session, id, new URL(auth.mcp!.resource).origin) } }) } }), own: (options.mcp !== false && options.mcp?.tools) || [], ...(translations && { translations }) })
    const providers = options.mcp && options.mcp[mcpToolProviders]
    const needsScope = providers || (options.mcp && options.mcp.tools?.length)
    const instructions = mcpServerInstructions(options.mcp ? options.mcp.instructions : undefined, engine ? [workflowInstructions, ...(engine.customSteps ? [customStepInstructions] : [])].join('\n') : undefined, ownOnly)
    const approvals = { secret: async () => currentSecret(await auth.secretKey()), used: singleUse() }
    const { resource } = auth.mcp
    const info = { name: appName, version: '1.0.0', icons: mcpIcons(resource, icons) }
    // Built per request, once the functions' routes below made what they call with
    const serverInput = async (session: Session, request: Request | undefined) => {
      const context = mcpToolContext(deps, meta, session, { locale: request ? requestLocale(locale, request) : locale, ...(request && { request }), requestURL: request?.url ?? resource, calls: ownCalls, provider, scope: needsScope ? await scope() : undefined })
      return { info, instructions, tools, context, report, rolesWithoutApproval: rolesWithoutApproval(writes) }
    }
    // The endpoint brings the MCP SDK, so it loads with the first request to it.
    let endpoint: Promise<ReturnType<typeof mcpEndpoint>> | undefined
    const loadEndpoint = () => endpoint ??= import('./mcp/mcp-endpoint').then((module) => module.mcpEndpoint({ ...(providers && { providers }), ownOnly, approvals, serverInput }))
    const mcp = auth.mcp
    configuredMcpRoutes(app, mcp, (address) => {
      const verify = address === resource ? mcpAuthenticate : mcpAuthenticator(authenticate, { resource: address }, options.mcp)!
      let handler: ReturnType<typeof mcpHandler> | undefined
      return async (request) => {
        handler ??= (await loadEndpoint())({ authenticate: verify, resource: address, scope: mcp.scope })
        return handler(request)
      }
    })
  }
  const upgradeAuthenticate = upgradeAuthenticator({ authenticate, ...(auth && { origins: auth.origins, sessionToken: betterAuthSessionToken(auth) }) })
  const decryptField = fieldDecrypter(deps)
  // The broadcasts and presences of the record channels, through the database's relay with several processes.
  const hubs = realtimeHubs(deps, realtime, report)
  const channels = channelSender(registry, hubs.records.broadcasts)
  // Functions refresh a person's pages on the relay, whose live queries their tokens are for.
  const refresh = liveRefresh(relay ? (userIds) => personPages.refresh(db, userIds) : undefined)
  const functionInput = { functions: apiFunctions, access: functionAccess, db, scope, records: (session: Session) => callerRecords(deps, session), documents: (session: Session) => callerDocuments(deps, session), channels, live: refresh, decryptField, provider, personalMailer: (auth && auth.personalMailOn && auth.personalMailer) || noPersonalMail, wake: () => wakeDispatch(deps), ...(deps.calls && { calls: deps.calls }), ...(appPeople && { people: appPeople }), ...(locale && { locale }) }
  const ownCalls = functionCalls(functionInput)
  app.route('/', functionRoutes({ ...functionInput, basePath: `${systemPath}/functions`, authenticate, onError, upgradeWebSocket, upgradeAuthenticate, ...(secret && { socketTicketSecret: secret, spendTicket: async (id: string) => (await deps.limiter.take(`socket-ticket|${id}`, { window: socketTicketUseSeconds, max: 1 })) === 0 }), report }))
  // Tickets that open a function's socket as the page that asked, for a sandboxed frame that holds no credential
  if (secret) app.route(socketTicketsPath(systemPath), guarded((routes) => void routes.route('/', socketTicketRoutes(apiFunctions, functionAccess, secret))))
  // Channels named by records, with presence and broadcasts, for whoever may read the record, a visitor too.
  if (upgradeWebSocket) {
    const visitors = (caller: Authenticator) => withAnonymous(caller, options.roles)
    // SQL's sends, with `sqlSends`, are read like the other processes' broadcasts: while a socket is open.
    const sends = sqlSends(realtime) ? databaseSends({ db, statementTimeoutMs: deps.statementTimeoutMs, registry, broadcasts: hubs.records.broadcasts, report }) : undefined
    const follow = () => {
      const unrelay = hubs.follow()
      const unsend = sends?.follow()
      return () => (unsend?.(), unrelay())
    }
    app.route(systemPath || '/', channelRoutes({ deps, upgradeWebSocket, authenticate: visitors(authenticate), authenticateUpgrade: visitors(upgradeAuthenticate), onError, hubs: hubs.records, follow, report }))
  }
  // supabase-js's `functions.invoke`, admitted by the app's keys and the tokens of `/api/sb/auth/v1`.
  const verifyGoTrue = auth ? jwtVerifier(goTrueTokens({ auth })) : () => Promise.reject(unauthorized('This app signs no user tokens'))
  if (supabaseApi) app.route('/', supabaseFunctionRoutes({ functions: apiFunctions, db, scope, keys: apiKeys, caller: apiKeyCaller({ keys: apiKeys, verify: verifyGoTrue }), live: refresh, onError }))
  else refuseSupabaseFunctions(apiFunctions)
  app.route('/', batchRoute(deps, authenticate, meta))
  app.route('/', fileRoutes(deps, authenticate))
  // Before the system endpoints, which want a token for everything under them
  if (notifications) {
    const devices = deviceStore(db, notifications)
    if (auth) removeDevicesWithUsers(auth, devices)
    app.route(devicesPath(systemPath), guarded((routes) => void routes.route('/', deviceRoutes(devices, { sessionRequired: Boolean(auth) }))))
    const history = historyStore(db, notifications)
    if (auth) removeHistoryWithUsers(auth, history)
    app.route(historyPath(systemPath), guarded((routes) => void routes.route('/', historyRoutes(history, auth?.origins ?? []))))
  }
  if (engine) app.route(workflowTypesPath(systemPath), guarded((routes) => void routes.route('/', workflowTypesRoute(deps, engine.types.types, engine.customTypes, engine.types.templates))))
  if (engine) app.route(workflowRunsPath(systemPath), guarded((routes) => void routes.route('/', workflowTraceRoute(deps, engine.readTrace))))
  // A relay ticket for a page signed in with the app's own sign-in, or with supabase-js's key and access token.
  const supabaseCaller = servesKeys ? apiKeyCaller({ keys: apiKeys, verify: verifyToken ?? verifyGoTrue }) : undefined
  const ticketCaller = withAnonymous(authenticate, options.roles)
  if (relay) app.route(relayTicketPath(systemPath), guarded((routes) => void routes.route('/', relay.routes()), supabaseCaller ? withSupabaseCallers(ticketCaller, supabaseCaller) : ticketCaller))
  if (relay && supabaseCaller) app.route(relayJoinPath, relay.supabaseJoin(supabaseCaller))
  // The relay's presence reports carry the presence key, never a sign-in.
  if (relay?.presenceRoutes) app.route(relayPresencePath(systemPath), relay.presenceRoutes)
  if (statusTables) app.route(statusPath(systemPath), guarded((routes) => void routes.route('/', statusRoutes(db, statusTables, locale))))
  if (appModels.some(hasSync)) app.route(syncStatusPath(systemPath), guarded((routes) => void routes.route('/', syncStatusRoutes(deps))))
  // When the caller's own sign-in last proved a passkey or a second step, which a page's StepUp asks for
  if (auth) app.route(strongSignInPath(systemPath), guarded((routes) => void routes.route('/', strongSignInRoutes())))
  // People's consent choices: kept in the app's own records, or read from the platform's consent provider
  const consentSource: ConsentSource | undefined = auth?.consentRecords
    ? { kind: 'records', db, settings: auth.consentRecords, limiter: deps.limiter, userIdOf: auth.userIdOf }
    : auth?.analytics?.provider && { kind: 'provider', read: remoteConsent(auth.analytics.provider) }
  if (consentSource) app.route(consentPath(systemPath), guarded((routes) => void routes.route('/', consentRoutes(consentSource)), consentCaller(authenticate)))
  if (deps.calls) app.route(ringsPath(systemPath), guarded((routes) => void routes.route('/', ringRoutes(deps.calls!))))
  // The guests' lobby and call socket, which take only guests' tokens; with organizations, the admin's switch for them.
  if (deps.calls && auth) {
    const addressOf = (request: Request) => getIP(request, auth.options)
    app.route(guestCallsPath(systemPath), guestRoutes({ calls: deps.calls, limiter: deps.limiter, addressOf, origins: auth.origins, onError, ...(upgradeWebSocket && { upgradeWebSocket }), report }))
    if (auth.organizations) app.route(guestCallsPath(systemPath, 'organization'), guarded((routes) => void routes.route('/', organizationGuestsRoute({ calls: deps.calls!, roleIn: organizationRole(auth) }))))
  }
  if (forms) app.route(`${systemPath}/forms`, formRoutes(deps, forms, authenticate))
  const links = unsubscribe && unsubscribeLinks({ appUrl: unsubscribe.appUrl, path: unsubscribePath(systemPath), secret: unsubscribeSecret(secret) })
  if (links) app.route(unsubscribePath(systemPath), unsubscribeRoutes(links, (target) => recordUnsubscribe(db, target), locale))
  if (mailFeedback) app.route(mailFeedbackPath(systemPath), mailFeedbackApp(db, globalThis.process?.env ?? {}))
  // supabase-js's `from()`, `rpc()`, `channel()` and `storage`, admitted by the app's keys and the tokens `/api/sb/auth/v1` signs.
  if (supabaseApi && supabaseCaller) {
    const caller = supabaseCaller
    // `from()` under the tables' RLS, and `rpc()` of the functions the config names, under their grants.
    app.route(restPath, restRoutes({ deps: { ...deps, rpc: supabaseApi.rpc, ...(auth && { storeTables: authStoreTables(auth) }) }, caller, report }))
    // `channel()`'s broadcasts sent without joining, on to the relay's channels of their topics.
    if (relay) app.route(`${realtimePath}/api/broadcast`, broadcastApi({ caller, access: channelAccess({ db, statementTimeoutMs: deps.statementTimeoutMs }), report, relayed: relay.supabaseBroadcasts }))
    // `storage` under the storage schema's RLS.
    if (files?.storage) {
      const storage = { db, statementTimeoutMs: deps.statementTimeoutMs, ...(deps.actorSetting && { actorSetting: deps.actorSetting }), store: files.providers[files.storage.provider]!.store, signer: files.signer, maxBytes: files.storage.maxBytes, caller }
      app.route(storagePath, storageRoutes({ deps: storage, report }))
    }
  } else {
    // Without the API, or without a key to admit its requests by, each of its clients reads why and what to set.
    app.route(supabasePath, supabaseApi ? unservedRoutes(noApiKey, ['rest', 'realtime', 'storage']) : unservedRoutes(apiOff))
  }
  // Before the workflows' guard, which wants a token for everything under it: the webhook address, the waiting Tasks'
  // answers, the runners' calls and their install script take none.
  if (engine) app.route(hooksBase(systemPath), engine.routes.hooks())
  if (engine) app.route(`${systemPath}/workflows/tasks`, engine.routes.tasks())
  if (engine?.routes.runners) app.route(`${systemPath}/runners/v1`, engine.routes.runners())
  if (engine?.routes.runnerInstall) app.route(`${systemPath}/runners/install.sh`, engine.routes.runnerInstall())
  if (engine) app.route(`${systemPath}/workflows`, guarded((routes) => void routes.route('/', engine.routes.issue())))
  app.route(basePath, api)
  app.route(`${deps.systemPath}/meta`, metaApp)
  // Before the system endpoints, which want a token for everything under them
  app.route(systemPath || '/', webManifestRoute(appName, identity, icons))
  app.route(deps.systemPath || '/', system)
  const derived = createDerived({ deps, computes, jobNames: jobs.map((job) => job.name) })
  // The outbox's dispatch is the effects' source of changes.
  const effects = createEffects({ deps, schema: changes })
  if (effects) setRunningEffects(effects)
  const sync = createSync({ deps, changes, views: viewModels, ...(auth && { admins: adminIds(auth), match: usersByEmail(auth) }), ...(servedAt !== undefined && { origin: servedAt }) })
  const onChanges = [engine?.onChanges, derived?.onChanges, effects?.intake, relay?.onChanges].filter((hook) => hook !== undefined)
  const webhooks = createWebhooks({ deps, subscriptions, functions: apiFunctions, channels, live: refresh, schema: changes, log: (line) => console.log(line), ...(table && { table }), ...(onChanges.length > 0 && { onChanges: async (trx: Db, batch: readonly ResourceChange[]) => { for (const hook of onChanges) await hook(trx, batch) } }) })
  const prune = ({ waitFirst = false } = {}) => startRealtimePrune({ db, statementTimeoutMs: deps.statementTimeoutMs, relayed: relayed(realtime), sqlSends: sqlSends(realtime), others: auth ? [auth.cleanTokenRevocations] : [], report, waitFirst })
  // The requests held open waiting, as runners' claims are, answered at once as the process closes.
  const stopHolding = async () => void (await engine?.stop())
  return Object.assign(app, { verifyPeople, startRealtimePrune: prune, stopHolding, decryptField, documents: functionInput.documents, organizationScope, metaPath: `${deps.systemPath}/meta`, ...(links && { unsubscribe: links }), jobs: [...webhooks.jobs, ...(auth ? auth.senderVerificationJobs : []), ...(auth ? auth.backchannelLogoutJobs : []), ...relayJobList, ...(engine ? engine.jobs : []), ...(derived ? derived.jobs : []), ...(effects ? effects.jobs : []), ...(sync ? sync.jobs : []), ...(withHistory && days !== undefined ? [pruneHistoryJob(changes, days, sync !== undefined)] : []), ...(appModels.some(hasBuckets) ? [bucketsRefreshJob(appModels)] : []), ...(mentions ? [mentions] : []), ...(fill ? [fill] : []), ...(notifications ? [pushJob(notifications, senders, auth && liveSessions(auth), muted, auth && !auth.organizations ? auth.activeAccountIds : undefined)] : [])] })
}

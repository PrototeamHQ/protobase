import type { MetaFrame } from './meta-frames'
import type { DocumentRegistry } from './documents/check-documents'
import type { ForeignKey } from './blocking-constraints'
import type { MailTemplate } from './mail/template/define-template'
import type { Translations } from '@protobase/layout'
import type { DialogModel, PageModel, ShellModel } from '@protobase/layout'
import type { Db } from '@protobase/query'
import type { Limiter } from './limits/limiter'
import type { BottomBarModel, ResolveOptions, UserMenuModel, ViewModel } from '@protobase/schema'
import type { Locale } from '@protobase/schema/internal'
import type { AnalyticsSettings } from './consent/consent-settings'
import type { BrowserReportingSettings } from './error-reporting/error-reporting-settings'
import type { CommentUsers } from './comments/comment-users'
import type { mentionJob } from './comments/mention-job'
import type { ModelSettings } from './assistant/chat-completions'
import type { EncryptionRuntime } from './encryption/runtime'
import type { FilesRuntime } from './files/runtime'
import type { MapSettings } from './maps/map-settings'
import type { Registry } from './registry'
import type { SourceOption } from './sources/source-settings'
import type { ScanGuard } from './scan-guard'
import type { CommitCheck } from './commit-checks'
import type { AuditQueue, Session, TenantValue, WriteCheck } from './types'
import type { ScopedHook } from './hook-scope'
import type { CallsService } from './calls/calls-service-type'
import type { MailSender } from './personal-mail/mail-sender'
import type { LiveTokens } from './live/token/live-tokens'
import type { ReplicaWatch } from './replica/watch-replica'
import type { SessionFact } from './shell/session-facts'

/** Everything a route needs, built once by `createAdmin` and passed down explicitly. */
export type Deps = {
  db: Db
  /** The rate limits every process serving the app shares, such as those of public forms and workflow webhooks. */
  limiter: Limiter
  registry: Registry
  views: ViewModel[]
  userMenu?: UserMenuModel
  /** The bottom bars, in config order. */
  bottomBars: BottomBarModel[]
  /** The app's shell and its plugins', joined, with named trees expanded (see `shell()`). */
  shell?: ShellModel
  /** The facts conditions read as `@session.<name>`, worked out from each caller's session (see `SessionFact`). */
  sessionFacts?: Readonly<Record<string, SessionFact>>
  pages: PageModel[]
  /** The dialogs flows open, each with the resources whose flows open it, whose records it opens on. */
  dialogs?: Array<{ dialog: DialogModel; resources: string[] }>
  /** The signed-in person's account page, at `/-/account`: the app's page named `account`, or the standard one. */
  account?: PageModel
  basePath: string
  /** Where the system endpoints live (`/meta`, `/openapi.json`, `/docs`): the parent of `basePath`, `/api` by default. */
  systemPath: string
  statementTimeoutMs: number
  /** How many operations one batch write takes (`AdminOptions.maxBatchOperations`). */
  maxBatchOperations: number
  /** The database's foreign keys that refuse a delete, read as the server starts (`CreateAdminInput.foreignKeys`). */
  foreignKeys?: ForeignKey[]
  guard: ScanGuard
  /** Run after every write, inside its transaction; one that names its resources runs only on theirs (`ScopedHook`). */
  hooks: readonly ScopedHook[]
  /** Run on a create's or update's body before its transaction opens (see `WriteCheck`). */
  writeChecks: readonly WriteCheck[]
  /** What the writes of one transaction leave to check before it commits; set for that transaction only. */
  commitChecks?: CommitCheck[]
  accessOptions: ResolveOptions
  grantNames?: import('./better-auth/names/resolve-names').ResolvedNames
  targets?: Map<string, { name: string; action: string; target: string }>
  /** Who may call each API function, which `/meta` keeps a page's `Image` of and the OpenAPI document lists it for; no function without them. */
  functionGates?: Record<string, (session: Session) => boolean>
  /** The resources the pages' `Settings` blocks show: every caller, an admin too, reads and writes only their own records. */
  settingsResources: ReadonlySet<string>
  /** The app's people while organizations are off. */
  appPeople?: import('./better-auth/organizations/app-people').AppPeople
  /** The presence resource restricted to the app's people. */
  peoplePresence?: string
  /** The names of user ids among an organization's members, for reader fields (`ReaderContext.memberNames`); none without organizations. */
  memberNames?: (organization: TenantValue, ids: readonly string[]) => Promise<Record<string, string>>
  /** The names of the config's form templates, which `.prepare()` can ask for (`servesForm`). */
  formNames?: ReadonlySet<string>
  /** Where reveals of sensitive fields are published. */
  audit: AuditQueue
  /** Gets the errors of work that runs after a request's response is decided, such as a committed write's file cleanup. */
  report: (error: unknown) => void
  /** Whether list items of a resource carry their permissions. */
  rowPermissions: (resource: string) => boolean
  /** The URL of the assistant backend that `/meta` names to callers who may use it: another origin's, or the built-in one's path. */
  assistant?: string
  /** The URL of the runtime updates endpoint that `/meta` names to admins. */
  runtime?: string
  /** Where the admin app sends its errors, which `/meta` names to everyone. */
  errorReporting?: BrowserReportingSettings
  /** The schemes of other apps a link may open, which the app declares (`AdminOptions['linkSchemes']`). */
  linkSchemes?: readonly string[]
  /** Session recording for people who consented (`auth.analytics`), which `/meta` names to signed-in callers. */
  analytics?: AnalyticsSettings
  /** The map style the admin app draws maps with and the layers they may switch to, which `/meta` names to everyone. */
  maps?: MapSettings
  /** Whether the shell draws the notification bell: notifications are on and their `ui` is not false. */
  bell?: boolean
  /** Whether people set their own status (`status: {}`), which `/meta` names to everyone. */
  status?: boolean
  /** The replication of the database when it is a read replica, which `/meta` names to everyone. */
  replica?: ReplicaWatch
  /** The VAPID public key browsers subscribe for Web Push with, when notifications have a web sender, which `/meta` names to everyone. */
  webPushKey?: string
  /** The language the admin app's screens are in for everyone, which `/meta` names to everyone. */
  locale?: Locale
  /** The app's own texts in each of its languages (from `locales/`), which `<Trans>` elements and labels read. */
  translations?: Translations
  /** The app's email templates, which the workflow step `Send email` lists and sends. */
  templates: MailTemplate<object>[]
  /** The other APIs whose resources `/meta` names to the callers they are for. */
  sources: SourceOption[]
  /** Providers, signing and scheduled deletes, when a resource has a file field. */
  files?: FilesRuntime
  /** The built pages of the app's frame elements, by name; in development, none, and `protobase dev` serves them. */
  frames?: Record<string, MetaFrame>
  /** The pages of the frame elements the server plugins add, by name, built by each plugin and served in development too. */
  pluginFrames?: Record<string, MetaFrame>
  /** The keys encrypted fields are sealed and revealed with, when a resource has one. */
  encryption?: EncryptionRuntime
  /** The transaction setting that tells the change capture who writes, when a resource has events or history (`changes.actor`). */
  actorSetting?: string
  /** Where record history is kept, when a resource has `.history()`, and the names of the users who made changes. */
  history?: { schema: string; actorNames?: (ids: readonly string[]) => Promise<Record<string, string>> }
  /**
   * When a resource has `.comments()`: with the project's auth, its users and the job that mails a mention; and the
   * origin of the app for a request's URL, which the mailed links go to.
   */
  comments?: { users?: CommentUsers; mentionJob?: ReturnType<typeof mentionJob>; appOrigin: (requestURL: string) => string }
  /**
   * When a resource has an AI field or a view an AI action: the model they call (none without a key), and where a model
   * that fails an action is reported.
   */
  ai?: { model?: ModelSettings; report?: (error: unknown) => void }
  /** With personal mail: every sender `userId` may choose (in `organizationId` when organizations are on), which an `f.mailSender()` field may hold (see `checkMailSenders`). */
  mailSenders?: (userId: string, organizationId?: string | null) => Promise<MailSender[]>
  /** With `calls`: the app's calls, which functions admit members to and the records' readers follow. */
  calls?: CallsService
  /** With the relay: the live tokens a list or record read of a live resource gives on `Prefer: live`. */
  liveTokens?: LiveTokens
  /** The app's documents by resource and name, which `<api>/<resource>/<key>/<name>` serves and functions draw. */
  documents?: DocumentRegistry
}

import type { ResolveOptions, RoleLimit } from '@protobase/schema'
import type { CorsOrigins } from './api-cors'
import type { ApiKeysOptions } from './api-keys/api-key-settings'
import type { SupabaseApiOptions } from './supabase-api/supabase-api-settings'
import type { AssistantOptions } from './assistant/assistant-settings'
import type { McpTool } from './assistant/tools'
import type { ErrorReportingOptions } from './error-reporting/error-reporting-settings'
import type { LocaleOption } from './locale/locale-option'
import type { MapOptions } from './maps/map-settings'
import type { McpToolsFor } from './mcp/mcp-request-tools'
import type { mcpToolProviders } from './mcp/tool-providers'
import type { McpWrites } from './mcp/mcp-writes'
import type { RuntimeOptions } from './runtime/runtime-settings'
import type { SourceOption } from './sources/source-settings'
import type { AuditQueue, PipelineHook, ScanGuardMode } from './types'

/** The resources API path used when the app leaves it unset. */
export const defaultApiPath = '/api/v1'

export type AdminOptions = {
  /** Default `/api/v1`. */
  basePath?: string
  /** Where the app is served, such as `https://admin.example.com`, for the links in what leaves it, in an app without `auth`, whose own address is used otherwise. */
  origin?: string
  /**
   * The app's publishable and secret keys, with which supabase-js calls the PostgREST-compatible `/api/sb/rest/v1` and
   * the Storage-compatible `/api/sb/storage/v1` once `supabaseApi` serves them (see `ApiKeysOptions`); default
   * `PROTOBASE_PUBLISHABLE_KEY` and `PROTOBASE_SECRET_KEY`. Without either, or with `false`, the app serves neither.
   */
  apiKeys?: ApiKeysOptions | false
  /**
   * The Supabase-compatible API at `/api/sb`, off by default (see `SupabaseApiOptions`): `true` serves it, and
   * `{ rpc: [...] }` also lets `rpc()` call the functions of the `public` schema it names. API keys alone do not turn it on.
   */
  supabaseApi?: SupabaseApiOptions
  /**
   * How long a query of an API request may run, set on every request's transaction with SET LOCAL; a query that runs
   * longer is a 504 that names the request. Default 1000: a query that needs longer wants an index or a simpler filter,
   * or belongs in a function or job with `longQueries`.
   * @configInteger 1
   */
  statementTimeoutMs?: number
  /**
   * How many operations one batch write (`POST /api/v1:batchWrite`) takes; a larger batch is a 400 and writes nothing.
   * Default 1000. The admin app's delete of a record with the records pointing at it sends them all in one batch.
   * @configInteger 1
   */
  maxBatchOperations?: number
  /** Reads that filter, sort or count values by a column no index serves. Default mode `reject`. */
  scanGuard?: { mode?: ScanGuardMode }
  /**
   * Runs inside the write transaction after each create, update and delete, with that transaction: database work only.
   * While a hook waits on anything else, such as an HTTP call, the transaction stays open with the row locked; a job the
   * hook enqueues does such work instead.
   */
  writeHooks?: PipelineHook[]
  /**
   * The project's roles (from `defineRoles`): an operation without an access rule needs the matching capability. Their
   * limits are checked against the resources at startup; an `anonymous` role opens the resources API to requests
   * without a token.
   */
  roles?: ResolveOptions['roles'] & { limits?: readonly RoleLimit[] }
  /** What an operation without a rule does; overrides the capability check. Without `roles` the default is allow. */
  defaultAccess?: ResolveOptions['defaultAccess']
  /** Whether list items carry their `permissions` (update, delete): true by default, or `{ except: [...] }` for resources that opt out. */
  rowPermissions?: boolean | { except: string[] }
  /** Receives an event for every reveal of a sensitive field. Default: printed to the console, nothing kept. */
  audit?: AuditQueue
  /**
   * Called with every error the API turns into a 500, and with the problem of every query the database stopped at its
   * statement timeout and every request that found all database connections busy, and the request it failed, so the
   * host can report it.
   */
  onUnhandledError?: (error: unknown, request?: Request) => void
  /**
   * Where the app's errors go: the server's 500s, stopped queries and crashes, and the admin app's errors in the
   * browser (see `ErrorReportingOptions`). Defaults to the DSN the platform passes in `PROTOBASE_SENTRY_DSN`; `false`
   * turns it off. `browser` sends the admin app's errors to a project of their own.
   */
  errorReporting?: ErrorReportingOptions | false
  /**
   * The schemes of other apps a `Link`'s `href` may open, besides `https:`, `http:`, `mailto:` and `tel:`, such as
   * `['editor']` for an editor's `editor://` install links. A link with another scheme stops startup, and one whose
   * href a record fills shows as text. `javascript`, `data` and the like cannot be declared.
   */
  linkSchemes?: string[]
  /** The assistant in the admin app's dock: a backend elsewhere or the built-in one (see `AssistantOptions`); `false` turns it off. */
  assistant?: AssistantOptions | false
  /**
   * The MCP endpoint, on with `auth.mcp`. `sql: true` also offers admins and the `ai` role
   * `run_read_only_query`, which reads the whole database as the app's database role, outside the access rules.
   * `writes: true` offers `create_record` and `update_record`, through the REST API's access rules, `validate` and write
   * hooks; the person approves each write in their client, and a client that cannot ask is refused.
   * `writes: { resources: ['tasks'] }` offers them on the listed resources only, and refuses a write to any other.
   * `writes: { rolesWithoutApproval: ['service'] }` lets a user holding one of those roles, such as a service account
   * with no person present, write without the approval; any other user is still asked. Each must be a role the app's
   * users can hold.
   * `tools`: the app's own tools, offered after the built-in ones whatever `writes` says. Their `records` follow the
   * caller's access rules. Direct queries through `db` have the organization scope of a protected API function.
   * A tool that changes data calls `approve` after any forms. `rolesWithoutApproval` skips only that approval.
   * A tool that never calls it writes unasked. A name taken twice, or by a built-in tool, stops startup.
   * With `auth.mcp.connectPageSection`, only the app's tools and instructions are offered. The built-in names are
   * free and the app's tools must enforce the choice using `session.client?.consentId` on each call.
   * `instructions`: the app's own text on using its endpoint, which clients read when they connect, after the
   * framework's text on reading records and before the workflow guide. Keep it static: what changes reaches clients
   * through the tools. An app text that takes it with the framework's past 4,096 characters stops startup.
   * `false`: the host serves its own MCP endpoint at `auth.mcp.path`, in front of this app. This app then answers 404
   * there and needs no `forScope`, while the OAuth provider's discovery stays.
   */
  mcp?: { sql?: boolean; writes?: McpWrites; tools?: McpTool[]; [mcpToolProviders]?: McpToolsFor[]; instructions?: string } | false
  /**
   * The websites whose browser code may call the API (`/api/*` but `/api/auth/*`) besides the app's own origins (see
   * `auth.origins`): a list of origins, or `*` for any. Defaults to the one the platform passes in
   * `PROTOBASE_CORS_ORIGINS` (`*` or comma separated), when set. A `mobile` section adds the app's Capacitor origins
   * (`capacitor://localhost`, `https://localhost`). With none of these nor other origins, the API sends no CORS headers.
   */
  cors?: CorsOrigins
  /** The runtime updates endpoint behind the top bar's update button (see `RuntimeOptions`); `false` turns it off. */
  runtime?: RuntimeOptions | false
  /**
   * The map style the app's maps (`l.map`, `d.map`) are drawn with, and the layers they may switch to (see
   * `MapOptions`). The style defaults to the one the platform passes in `PROTOBASE_MAP_STYLE_URL`; without either, or
   * with `false`, the app draws no maps.
   */
  maps?: MapOptions | false
  /**
   * The language of the admin app's built-in screens and of its numbers and dates, for every user: `'en'` or `'nl'`.
   * Unset, each user sees their browser's language when the screens come in it, and English otherwise.
   */
  locale?: LocaleOption
  /**
   * Other Protobase APIs whose resources the admin app draws as its own (see `SourceOption`), before the ones the
   * platform lists in `PROTOBASE_SOURCES`; `false` turns both off.
   */
  sources?: SourceOption[] | false
}

import type { ModuleSelection } from './modules'
import type {
  AdminOptions,
  AppIdentity,
  AssistantOptions,
  AuthenticateSettings,
  AuthSettings,
  CallsOptions,
  EventsOptions,
  FileProviderSettings,
  FilesOptions,
  HistoryOptions,
  JobDeclaration,
  MobileConfig,
  NotificationsOptions,
  RealtimeOptions,
  ServerPluginOption,
  StatusOptions,
  WebhooksOptions,
  WorkflowsOptions,
} from '@protobase/server'

/**
 * `auth`: sign-in (see `AuthSettings`). Its URL, secrets and name are the app's (`url`, `secret`, `previousSecrets`,
 * `name`), and so are its signing keys' (`signingKeyDays`, `signingKeyGraceDays`).
 */
export type AuthConfig = Omit<AuthSettings, 'baseURL' | 'secret' | 'appName' | 'previousSecrets' | 'signingKeyDays' | 'signingKeyGraceDays'>

/** `files`: where file fields keep their bytes (see `FilesOptions`), with the providers as data. */
export type FilesConfig = Omit<FilesOptions, 'providers' | 'sharp'> & {
  /**
   * Providers by name: `{ kind: 'local', dir }`, `{ kind: 's3', bucket }`, or `{ kind: 'custom' }`, the default export
   * of `files/<name>.ts`. Name the role (`archive`), not the vendor.
   */
  providers?: Record<string, FileProviderSettings | { kind: 'custom' }>
  /** The image library of image fields' variants and placeholders, by its package name, loaded when the app serves. */
  images?: 'sharp'
}

/** The app itself: its name, address, secret, language, time zone and colours. */
type AppKeys = AppIdentity & {
  /** The app's name: sign-in prompts, the mail it sends, the tab titles and the installed app; `PROTOBASE_APP_NAME` overrides it. Default `Protobase`. */
  name?: string
  /**
   * The app's public URL, such as `https://admin.example.com`: the issuer of its tokens and where its emails link to.
   * Default `PROTOBASE_URL`, or in `protobase dev` the dev server's own; required with sign-in otherwise.
   */
  url?: string
  /**
   * The app's secret, made with `openssl rand -base64 32`: it signs session cookies, upload tickets and download links,
   * public forms' bot checks and unsubscribe links, and encrypts the token signing keys. Default `PROTOBASE_SECRET`; required with sign-in.
   */
  secret?: string
  /**
   * The app's secrets before `secret`, newest first: what they encrypted still decrypts, so the token signing keys keep
   * signing after the secret changes. Keep one listed while the keys it encrypted sign (`signingKeyDays`), and while
   * two-factor authenticator apps set up with it are in use. Default `PROTOBASE_PREVIOUS_SECRETS`, comma separated.
   */
  previousSecrets?: string[]
  /** Days a token signing key signs before a new one takes over. Default 30. */
  signingKeyDays?: number
  /** Days a replaced signing key still verifies the tokens it signed. Default 7, at least 1. */
  signingKeyGraceDays?: number
  /** The language of the admin app's built-in screens and of its numbers and dates, for every user: `'en'` or `'nl'`; unset, each user's browser's. */
  locale?: NonNullable<AdminOptions['locale']>
  /** The time zone the jobs' schedules are read in unless a job names its own, such as `Europe/Amsterdam`. Default `UTC`. */
  timezone?: string
}

/** The API's options (see `AdminOptions`), as data, four of them renamed so they read plainly beside the rest. */
type ApiOptionKeys = Omit<AdminOptions, 'basePath' | 'roles' | 'writeHooks' | 'audit' | 'onUnhandledError' | 'assistant' | 'locale' | 'mcp' | 'runtime' | 'sources'> & {
  /** The path of the REST API; default `/api/v1` (`AdminOptions['basePath']`). */
  apiPath?: AdminOptions['basePath']
  /** The write hooks by name, run in this order inside each write's transaction; each is `hooks/<name>.ts`. */
  writeHooks?: string[]
  assistant?: Omit<AssistantOptions, 'tools' | 'fetch'> | false
  /**
   * The MCP endpoint's tools: `sql`, `writes`, or `false` for a host that serves its own (`AdminOptions['mcp']`);
   * `auth.mcp` turns MCP on. The app's own tools are mcp/tools.ts's.
   */
  mcpEndpoint?: Omit<Exclude<AdminOptions['mcp'], false | undefined>, 'tools'> | false
  /** The runtime updates endpoint behind the top bar's update button (`AdminOptions['runtime']`). */
  runtimeUpdates?: AdminOptions['runtime']
  /** Other Protobase APIs whose resources the admin app draws as its own (`AdminOptions['sources']`). */
  remoteResources?: AdminOptions['sources']
}

/**
 * What `protobase.config.ts` (or `protobase.config.json`) describes: one flat object of plain data, everything optional.
 * The project's code is found by its path: resources in `config/`, roles in `config/roles.ts`, functions in
 * `functions/`, each job's run in `jobs/<name>.ts`, each write hook in `hooks/<name>.ts`, and the auth hooks in
 * `auth/hooks.ts`, among others (see the config reference). The database is `DATABASE_URL`'s.
 */
export type ProtobaseConfig = AppKeys &
  ApiOptionKeys & {
    /** Modules to enable, each configured with its typed constructor. */
    modules?: readonly ModuleSelection[]
    /**
     * Sign-in (see `AuthConfig`), on by default with its own defaults; `false` turns it off, as does an
     * `authenticate.jwksUrl` that trusts an auth server elsewhere. Its hooks are `auth/hooks.ts`.
     */
    auth?: AuthConfig | false
    /** How the API verifies tokens; default the tokens of `auth` (see `AuthenticateSettings`). */
    authenticate?: AuthenticateSettings
    /** The app's jobs by name: what each does, its arguments and when it runs; its run is `jobs/<name>.ts`. */
    jobs?: Record<string, JobDeclaration>
    files?: FilesConfig
    /** Where the changes that resources' events are raised from are captured (see `EventsOptions`). */
    events?: EventsOptions
    /** How long the history of resources with `.history()` is kept (see `HistoryOptions`). */
    history?: HistoryOptions
    /** Webhook subscriptions made in the admin app (see `WebhooksOptions`); `{}` turns them on. */
    webhooks?: Omit<WebhooksOptions, 'ownerRoles'>
    /**
     * Workflows made in the admin app and run on the app's jobs (see `WorkflowsOptions`); `{}` turns them on. Its saver
     * roles are `workflows/saved-by-roles.ts`; its own plugins are `workflows/plugins/<name>.ts`.
     */
    workflows?: Omit<WorkflowsOptions, 'savedByRoles' | 'plugins'> & {
      /** Packages of workflow plugins the app runs beside the built-in types and its own plugins, by package name. */
      plugins?: string[]
    }
    /**
     * The renderers of the app's documents (`document()` exported from the config), by package name, each drawing the
     * documents of one root block, such as `@protobase/documents/server` for `<Document>`.
     */
    documents?: { renderers: string[] }
    /**
     * The server plugins the app runs (see `defineServerPlugin`), each a package's default export with the settings it
     * gets, before those `PROTOBASE_SERVER_PLUGINS` adds.
     */
    serverPlugins?: ServerPluginOption[]
    /** How the record channels are served: `{ processes: 'many' }` when several processes serve the app, `{ sqlSends: true }` to broadcast to channels from SQL, `{ relay }` to hand the connections to a realtime relay (see `RealtimeOptions`). */
    realtime?: RealtimeOptions
    /** Each user's devices and inbox (see `NotificationsOptions`); `{}` turns them on. */
    notifications?: Omit<NotificationsOptions, 'store' | 'historyStore' | 'senders'>
    /** People set their own status and see those they share an organization with (see `StatusOptions`); `{}` turns it on, and it needs organizations. */
    status?: StatusOptions
    /** The media server behind the calls functions admit members to with `calls.join` (see `CallsOptions`). */
    calls?: CallsOptions
    /** The app's iOS and Android build (see `MobileConfig`). */
    mobile?: MobileConfig
    /**
     * `true` gives bulk mail a one-click unsubscribe: mail a job sends with `bulk: true` and a `topic` carries the
     * recipient's own unsubscribe link, and is not sent to whoever unsubscribed from its topic. Its links are on `url`
     * and signed with `secret`; `protobase migration` writes its table, `mail.unsubscribes`. The server that signs the mail must DKIM-sign
     * both unsubscribe headers, or mail clients show no button. Off by default.
     */
    unsubscribe?: boolean
    /**
     * `true` takes the bounces and spam complaints of the mail the app sends as `mail_feedback` records, with the events
     * `mail_feedback.bounced` and `mail_feedback.complained`, at `POST /api/mail/feedback/<provider>`: `ses` once
     * `PROTOBASE_MAIL_FEEDBACK_SES_TOPICS` names its SNS topics, `resend` once `PROTOBASE_MAIL_FEEDBACK_RESEND_SECRET` is
     * set, and `protobase` with `PROTOBASE_SECRET`. `protobase migration` writes its table, `mail.feedback`. Protobase
     * sends on regardless: the app decides what a bounce means. Off by default.
     */
    mailFeedback?: boolean
    /**
     * `true` keeps the tables the app's users add in its own database and serves each one like a resource of the config;
     * `protobase migration` writes the schemas they need. Off by default. With organizations, each keeps its own tables;
     * refused with `authenticate.organizations` alone.
     */
    userTables?: boolean
    /**
     * `'none'` says the app has no resources on purpose, such as an app that only signs people in: `protobase doctor`
     * then accepts a config with none, and refuses one that exports any. Unset, doctor refuses an app with none, which
     * has usually lost them by mistake.
     */
    resources?: 'none'
  }

/**
 * Which command reads the config: `dev`, `build`, `serve` (also a worker and the serve runtime's `create-admin`), or `tool`, any
 * other command over the project, such as `migration`, `users` or `doctor`.
 */
export type ConfigCommand = 'dev' | 'build' | 'serve' | 'tool'

/** What a config function is called with. */
export type ConfigEnv = {
  command: ConfigCommand
  /** The environment: `process.env`, with the project's .env loaded. */
  env: Record<string, string | undefined>
  /** The project's folder. */
  root: string
}

/** A config, or a function of the `ConfigEnv` that returns one, at once or as a promise. */
export type ConfigFunction = (configEnv: ConfigEnv) => ProtobaseConfig | Promise<ProtobaseConfig>

/** What `protobase.config.ts` default-exports. */
export type ConfigInput = ProtobaseConfig | ConfigFunction

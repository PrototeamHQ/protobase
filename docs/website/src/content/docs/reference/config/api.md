---
title: API options
description: The config keys of the REST API, its path, keys, CORS, access defaults, query limits, error reporting, write hooks, MCP tools, remote resources, runtime updates and Realtime across processes, and the files of the API's own hooks.
---

The keys of the API, at the top level of [`protobase.config.ts`](/reference/config/). The API itself is described in [REST API](/reference/api/).

## apiPath

- **Type:** `string`
- **Default:** `/api/v1`

The path of the REST API on the app's origin. A bundle serves only `/api/v1`: `protobase serve`, the serve runtime and `protobase worker` refuse a config with another path, so another one works in `protobase dev` and in a server of the app's own around `createAdmin`.

```ts
export default defineConfig({ apiPath: '/api/v2' })
```

## apiKeys

- **Type:** `{ publishable_key?: string; secret_key?: string } | false`
- **Default:** `PROTOBASE_PUBLISHABLE_KEY` and `PROTOBASE_SECRET_KEY`
- **Environment variables:** `PROTOBASE_PUBLISHABLE_KEY`, `PROTOBASE_SECRET_KEY`

The app's two keys, for clients that call it the way they call Supabase: with one, and [`supabaseApi`](#supabaseapi) on, the app serves the PostgREST-compatible `/api/sb/rest/v1` and the Storage-compatible `/api/sb/storage/v1`. A key alone serves none of them. The publishable key is safe in a browser and makes a request anonymous or its signed-in user's; the secret key stays on servers and makes a request the app's own. A publishable key that looks like a secret one, the other way round, or both the same stop the app at start. Without either, or with `false`, the app serves none of them. See [Supabase client API](/reference/supabase-rest/).

```ts
export default defineConfig(({ env }) => ({
  apiKeys: { publishable_key: env.PUBLISHABLE_KEY, secret_key: env.SECRET_KEY },
}))
```

## supabaseApi

- **Type:** `boolean | { rpc?: string[] }`
- **Default:** `false`

The Supabase-compatible API at `/api/sb`, off by default: API keys alone do not turn it on. `true` serves its REST API, Realtime, Storage, Auth and the functions with `supabase: true`, and `rpc()` calls no function; `{ rpc: [...] }` also lets `rpc()` call the functions of the `public` schema it names, under their grants. Any other function answers as one that does not exist. While it is off, every request under `/api/sb` answers `404` naming this setting, and a function with `supabase: true` stops the app at start. With it on, the app needs the `function_privileges` schema module, which takes `EXECUTE` from `PUBLIC`. See [Turning it on](/reference/supabase-rest/#turning-it-on) and [Functions](/reference/supabase-rest/#functions).

```ts
export default defineConfig({ supabaseApi: { rpc: ['take_inventory_items'] } })
```

## cors

- **Type:** `'*' | string[]`
- **Default:** `PROTOBASE_CORS_ORIGINS`, `*` or comma separated, when set
- **Environment variable:** `PROTOBASE_CORS_ORIGINS`

The websites whose browser code may call the API (`/api/*` but `/api/auth/*`) besides the app's own origins: a list of origins, or `*` for any. A [`mobile`](/reference/config/app/#mobile) section adds the app's Capacitor origins. With none, the API sends no CORS headers for other websites. See [CORS](/reference/api/#cors).

```ts
export default defineConfig({ cors: ['https://shop.example.com'] })
```

## defaultAccess

- **Type:** `'allow' | 'deny'`
- **Default:** without roles, `allow`; with roles, the capability check

What an operation without an access rule does, over the capability check of the roles in `config/roles.ts`. `allow` together with roles opens such operations to every user, and the app warns about it at start. See [Access](/reference/access/).

```ts
export default defineConfig({ defaultAccess: 'deny' })
```

## rowPermissions

- **Type:** `boolean | { except: string[] }`
- **Default:** `true`

Whether list items carry update and delete permissions. Use `{ except: [...] }` to omit them for selected resources. Items with [record actions](/reference/access/#record-grants) still carry `permissions.actions`. See [Record permissions](/reference/api/#record-permissions).

```ts
export default defineConfig({ rowPermissions: { except: ['events'] } })
```

## statementTimeoutMs

- **Type:** `number`
- **Default:** `1000`

How long a query of an API request may run, in milliseconds; a query that runs longer answers `504` and names the request. A query that needs longer wants an index or a simpler filter, or belongs in a function or a job with `longQueries`. See [Safety](/reference/api/#safety).

```ts
export default defineConfig({ statementTimeoutMs: 3000 })
```

## maxBatchOperations

- **Type:** `number`
- **Default:** `1000`

How many operations a client's [batch write](/reference/api/#batch-writes) takes, a whole number of 1 or more; a larger batch answers `400` and writes nothing, and any other value stops the server at start. It counts the operations sent, not the rows the database removes with them, such as those an `on delete cascade` key deletes. The assistant's and MCP's `batch_write` keep to it too; the app's own batches, such as a workflow's **Create records**, do not. The admin app deletes a record and the records pointing at it in one batch, so this is also the most records one such delete names.

```ts
export default defineConfig({ maxBatchOperations: 2000 })
```

## scanGuard

- **Type:** `{ mode?: 'reject' | 'warn' | 'off' }`
- **Default:** `{ mode: 'reject' }`

What the API does with reads that filter, sort or count by a column no index serves: refuse them, let them through with a warning, or let them through. See [Safety](/reference/api/#safety).

```ts
export default defineConfig({ scanGuard: { mode: 'warn' } })
```

## errorReporting

- **Type:** `{ dsn?: string; environment?: string; release?: string; tags?: Record<string, string>; browser?: { dsn?: string; tags?: Record<string, string>; urlQueries?: boolean } | false } | false`
- **Default:** the DSN in `PROTOBASE_SENTRY_DSN`, when set, and the release in `PROTOBASE_SENTRY_RELEASE`
- **Environment variables:** `PROTOBASE_SENTRY_DSN`, `PROTOBASE_SENTRY_RELEASE`, `PROTOBASE_BROWSER_SENTRY_DSN`

Where the app's errors go: the server's `500`s, stopped queries and crashes, and the admin app's errors in the browser. `dsn` is a project's DSN in Sentry or a tracker that speaks its protocol, such as Bugsink or GlitchTip; `environment` names the deployment there; `release` the version deployed, such as its commit; and `tags` go on every error, such as `{ app: 'console' }`. `false` turns it off. A DSN without a public key or a project id stops the app at start, and so does a secret key in the DSN the browser gets, as `/api/meta` gives that one to every browser. `browser` sends the admin app's errors to a project of their own: its `dsn`, else `PROTOBASE_BROWSER_SENTRY_DSN`, else the server's, with its `tags` besides the shared ones, such as `{ page: 'console' }`; `browser: false` keeps the browser from reporting while the server does. A browser report leaves out every URL's query and fragment, which can hold an OAuth code or a one-time code; `urlQueries: true` keeps them, their credential parameters still filtered by name. See [Error reporting](/reference/api/#error-reporting).

```ts
export default defineConfig(({ command }) => ({
  errorReporting: command === 'dev' ? false : { environment: 'staging' },
}))
```

## writeHooks

- **Type:** `string[]`
- **Default:** none

The write hooks by name, run in this order inside each create's, update's and delete's transaction, with that transaction. Each is the default export of `hooks/<name>.ts`, loaded on the first write; a name without its file stops the app at start with an error that names the file. A hook does database work only: while it waits on anything else, such as an HTTP call, the row stays locked, so it enqueues a job for such work. [Enqueueing](/reference/jobs/#enqueueing) shows a hook that does. A hook sees the row as written; values the server makes before the write, such as a generated key, come from a resource's [`.prepare()`](/reference/data-config/#preparing-a-record).

```ts
export default defineConfig({ writeHooks: ['queue-sent-invoice'] })
```

A token made on create, by contrast, goes in the resource, so its `not null` column is written with the record:

```ts
resource('api_tokens')
  // ...
  .prepare((values, { operation }) => (operation === 'create' ? { ...values, token: randomBytes(24).toString('base64url') } : values))
```

## mcpEndpoint

- **Type:** `{ sql?: boolean; writes?: boolean | { resources?: string[]; rolesWithoutApproval?: string[] }; instructions?: string } | false`
- **Default:** the read tools only: `list_resources`, `describe_resource`, `list_records`, `count_records` and `get_record`, then the tools of `mcp/tools.ts`

The MCP endpoint's tools; [`auth.mcp`](/reference/config/sign-in/#authmcp) turns the endpoint on. `sql: true` also offers admins and the `ai` role `run_read_only_query`, which reads the whole database outside the access rules. `writes: true` offers `create_record`, `update_record`, `delete_record` and `batch_write` through the REST API's rules, each approved by the person in their client; `writes.resources` limits them to the resources named, and `writes.rolesWithoutApproval` lets holders of those roles, such as a service account, write without the approval. `instructions` is the app's own text clients read when they connect, after the framework's, within 2,691 characters: see [The app's instructions](/reference/mcp/#the-apps-instructions). `false` is for a host that serves its own MCP endpoint at `auth.mcp.path`, in front of this app. See [MCP](/reference/mcp/#the-tools). The app's own tools are the default export of `mcp/tools.ts`, an array of `defineTool(...)`, offered after these; with [extensions](/reference/config/#extensions), the extensions' come first. See [The app's own tools](/reference/mcp/#the-apps-own-tools).

```ts
export default defineConfig({ auth: { mcp: true }, mcpEndpoint: { writes: { resources: ['tasks'] } } })
```

With [`auth.mcp.connectPageSection`](/reference/auth/#choices-on-the-connect-page), only the app's tools and instructions are available. Startup and `protobase doctor` reject `sql`, a boolean `writes` and `writes.resources` because those settings control built-in tools. You can still set `writes.rolesWithoutApproval` and supply up to 4,096 characters of `instructions`.

## remoteResources

- **Type:** `{ url: string; label: string; resources: string[]; roles?: string[] }[] | false`
- **Default:** those `PROTOBASE_SOURCES` lists
- **Environment variable:** `PROTOBASE_SOURCES`, a JSON list of the same objects, added after the config's

Other Protobase APIs whose resources the admin app draws as its own. `url` is the other API's resources API, such as `https://other.example.com/api/v1`; `label` names it to people when it cannot be reached; `resources` are the ones drawn from it; with `roles`, only callers holding one of them see it. `false` turns off both the config's and the variable's. See [Remote resources](/reference/remote-resources/#declaring-a-source).

```ts
export default defineConfig({
  remoteResources: [{ url: 'https://crm.example.com/api/v1', label: 'CRM', resources: ['contacts'] }],
})
```

## runtimeUpdates

- **Type:** `{ url?: string } | false`
- **Default:** `PROTOBASE_RUNTIME_URL`, when set
- **Environment variable:** `PROTOBASE_RUNTIME_URL`

The endpoint that reports the app's runtime version and updates it, such as a hosting platform's; the top bar shows an update button to admins from what it answers. `false` turns it off. See [Runtime updates](/reference/versioning/#runtime-updates).

```ts
export default defineConfig({ runtimeUpdates: false })
```

## realtime

- **Type:** `{ processes?: 'one' | 'many', sqlSends?: boolean, relay?: { url, app, apiKey, ticketKey, channels, presence? } }`
- **Default:** `{ processes: 'one', sqlSends: false }`

How [channels](/reference/channels/) are served. With `'one'`, one process serves the app, and broadcasts and presence go between its channels in memory. Set `'many'` when several processes serve the app behind one address: broadcasts and presence then go between the processes through the `realtime_relay` schema of the app's database, which [`protobase migration`](/reference/cli/#migration) writes and the server finds in the [record of migrations](/guides/deploy/#the-record-of-migrations) at start. See [Several processes](/reference/channels/#several-processes). Set `sqlSends: true` to let SQL in the app's database broadcast to channels with `channels.send()`, from the `channels` schema that `protobase migration` writes and the server finds in the record of migrations at start. See [From SQL](/reference/channels/#from-sql). With `relay`, the app also hands its realtime connections to a relay, so it can sleep while people stay connected, and its pages take [live updates](/reference/live/) over it; see [Realtime relay](/reference/realtime-relay/).

```ts
export default defineConfig({ realtime: { processes: 'many', sqlSends: true } })
```

## calls

- **Type:** `{ backend: { kind: 'livekit', url: string, apiKey: string, apiSecret: string } | { kind: 'peer', iceServers?: { urls: string[], username?: string, credential?: string }[] } }`
- **Default:** none: no calls

The media plugin that carries the audio and video of the calls API functions admit members to with `calls.join`: a LiveKit server, or the members' browsers peer to peer. Without it, `calls.join` rejects and the app loads no calls code. See [Calls](/reference/calls/).

```ts
export default defineConfig(({ env }) => ({
  calls: { backend: { kind: 'livekit', url: env.LIVEKIT_URL!, apiKey: env.LIVEKIT_API_KEY!, apiSecret: env.LIVEKIT_API_SECRET! } },
}))
```

## userTables

- **Type:** `boolean`
- **Default:** `false`

`true` keeps the tables the app's users add in its own database, in the `table_definitions` and `user_tables` schemas that [`protobase migration`](/reference/cli/#migration) writes, and serves each one like a resource in code. With [organizations](/reference/auth/#organizations), each organization keeps its own tables; an API that trusts the organization tokens of an auth server elsewhere (`authenticate.organizations` without `auth.organizations`) cannot turn it on. See [User tables](/reference/user-tables/).

```ts
export default defineConfig({ userTables: true })
```

## serverPlugins

- **Type:** `{ package: string; settings?: Record<string, JsonValue> }[]`
- **Default:** none, and those the environment variable lists
- **Environment variable:** `PROTOBASE_SERVER_PLUGINS`, package names or absolute module paths separated by commas, run after the config's

The server plugins the app runs. `package` names a package of the project whose default export is a `defineServerPlugin(...)`, or the absolute path of such a module; the plugin gets `settings`, which its own schema checks at startup. Each runs once, where it is first listed. A `protobase build` bundle carries the packages `serverPlugins` names; where it serves, a package `PROTOBASE_SERVER_PLUGINS` names is one of those, or else one installed where the server runs, as a host installs the plugins it runs in every app. See [Server plugins](/reference/server-plugins/).

```ts
export default defineConfig({
  serverPlugins: [{ package: '@acme/review-tools', settings: { tone: 'green' } }],
})
```

## Code of the API

Two files of the project's own change what the API does, each its default export, with no key in the config:

- `hooks/error.ts`: called with every error the API answers `500` for, every query stopped at its statement timeout and every request that found all database connections busy, and the request it failed, so the app can report it. See [Errors](/reference/api/#errors).
- `audit/queue.ts`: the `AuditQueue` that receives an event for every reveal of a sensitive field; without it, each is printed to the console and nothing is kept. See [Sensitive fields and audit](/reference/api/#sensitive-fields-and-audit).

```ts
// hooks/error.ts
export default (error: unknown, request?: Request) => {
  console.error(request?.url, error)
}
```

---
title: Configuring Protobase
description: The project's config file, protobase.config.ts or protobase.config.json, as one object of data; defineConfig and its function form, $env values, where the project's code is found and how extensions merge.
---

Protobase reads its config from one file in the project's root: `protobase.config.ts`, or `protobase.config.json` for the same object as JSON. The file describes the whole app as one flat object of data: its address and secret, sign-in, the jobs, the file providers and the API's settings. Every key is optional; Protobase has a default for each, and a project without a config file is a config of defaults.

```ts
// protobase.config.ts
import { defineConfig } from '@protobase/config'

export default defineConfig({
  timezone: 'Europe/Amsterdam',
  auth: { roles: { sales: 'Sales' }, organizations: { enabled: true, default: { id: 'main', name: 'Main', slug: 'main' } } },
  jobs: {
    'send-invoice': { description: 'Mails an invoice to its customer.', arguments: { invoiceId: 'bigint' }, maxAttempts: 5 },
  },
  writeHooks: ['queue-sent-invoice'],
})
```

The config names things; it never holds or imports their code. Protobase finds the code by its path, so the job above runs `jobs/send-invoice.ts` and the write hook is `hooks/queue-sent-invoice.ts`.

Each key is described with its type and default in the option pages:

| Page | Keys |
| --- | --- |
| [App options](/reference/config/app/) | `name`, `url`, `secret`, `previousSecrets`, `locale`, `timezone`, `themeColor`, `backgroundColor`, `mobile`, `resources` |
| [Sign-in options](/reference/config/sign-in/) | `auth`, `authenticate`, `signingKeyDays`, `signingKeyGraceDays` |
| [API options](/reference/config/api/) | `apiPath`, `apiKeys`, `supabaseApi`, `cors`, `defaultAccess`, `rowPermissions`, `statementTimeoutMs`, `maxBatchOperations`, `scanGuard`, `errorReporting`, `serverPlugins`, `writeHooks`, `mcpEndpoint`, `remoteResources`, `runtimeUpdates`, `realtime`, `calls`, `userTables` |
| [Admin app options](/reference/config/admin-app/) | `assistant`, `maps`, `linkSchemes` |
| [Jobs and events options](/reference/config/jobs-and-events/) | `jobs`, `events`, `history`, `webhooks`, `workflows`, `notifications`, `status`, `unsubscribe`, `mailFeedback` |
| [Files options](/reference/config/files/) | `files` |

## Checking the config

Run `protobase doctor --without-database` from the app's folder to check its settings without connecting to a database. Doctor reports problems together. Each error names the setting and explains what it accepts. For a misspelling, Doctor suggests a nearby name when one exists. Fix the reported values and remove or rename unknown settings, then run Doctor again.

`protobase dev`, `protobase build`, `protobase migrate` and `protobase serve` check the settings they load even when the project has never run a TypeScript check. A config function is checked after it returns, using the command and environment where it runs. Existing deploy bundles with valid settings can be used as they are. If a bundle contains a wrong setting, fix it in the source config and rebuild the bundle.

## Config types

`defineConfig` from `@protobase/config` types every key and returns its argument as it is, so the editor completes and checks the config without anything running. The package exports the types too: `ProtobaseConfig` is the object, and `AuthConfig` and `FilesConfig` are its `auth` and `files`.

```ts
import type { ProtobaseConfig } from '@protobase/config'

const config: ProtobaseConfig = { timezone: 'Europe/Amsterdam' }
export default config
```

## Conditional config

`defineConfig` also takes a function, which gets the command that reads the config, the environment and the project's folder, and returns a config:

```ts
export default defineConfig(({ command, env }) => ({
  auth: { trustedOrigins: env.TUNNEL_URL ? [env.TUNNEL_URL] : undefined },
  errorReporting: command === 'dev' ? false : undefined,
}))
```

| | |
| --- | --- |
| `command` | `dev`, `build` (also `protobase ios` and `protobase android`, which build the app's files as a deploy bundle), `serve` (also `protobase worker` and the serve runtime's `call`, `create-admin` and `token`), or `tool` for commands such as `migration`, `migrate`, `users` and `doctor` |
| `env` | `process.env`, with the project's `.env` loaded |
| `root` | the project's folder |

`protobase serve` reads a bundle's config again where it runs, with that environment, so a bundle built once serves with each host's own variables. The types are `ConfigEnv`, `ConfigCommand` and `ConfigFunction`.

## Async config

The function may be async, and return its config as a promise:

```ts
import { readFile } from 'node:fs/promises'

export default defineConfig(async ({ root }) => ({
  maps: JSON.parse(await readFile(`${root}/maps.json`, 'utf8')),
}))
```

A config may read files of its own with Node's `fs`, and import values from other files, such as a list of map layers, as any module can.

## Environment variables

Secrets are values like any other, read from the environment. Several keys fall back to a variable of their own when the config leaves them out, such as `url` to `PROTOBASE_URL`; each option names its variable. A TypeScript config reads any other variable from `env` (or `process.env`, which holds the same):

```ts
export default defineConfig(({ env }) => ({
  auth: { trustedOrigins: env.TUNNEL_URLS?.split(',') },
}))
```

A JSON config reads one with an `$env` value: `{ "$env": "NAME" }`, with `"default"` for when the variable is unset or blank, and `"split": ","` for a list of its non-empty parts, each trimmed. An unset variable without a default leaves an optional setting out. An item in a list keeps its place as `undefined`. The default is used as written and must match the setting's type.

For a setting that only takes a number, Protobase converts the variable and checks the setting's limits. Settings that also take text, such as durations and sizes, keep the text. In a TypeScript config, the same `$env` value looks like this:

```ts
export default { signingKeyGraceDays: { $env: 'GRACE_DAYS', default: 7 } }
```

If a TypeScript config reads the variable directly, use Zod to parse a required positive whole number:

```ts
import { z } from 'zod'

const days = z.coerce.number().int().min(1)
export default defineConfig(({ env }) => ({ signingKeyGraceDays: days.parse(env.GRACE_DAYS) }))
```

For an optional variable, trim it and leave the setting `undefined` if it is missing or blank. Call `.parse()` only when there is text to read. A required variable that could be blank also needs an explicit blank check before parsing.

The app's database is `DATABASE_URL`'s, with the pool size of `PROTOBASE_DB_CONNECTIONS`; neither is a key of the config.

## The same config as JSON

`protobase.config.json` holds the same object as JSON, with [`$env` values](#environment-variables) for what the environment gives:

```json
{
  "$schema": "./node_modules/@protobase/config/schema.json",
  "url": { "$env": "PROTOBASE_URL" },
  "signingKeyGraceDays": { "$env": "GRACE_DAYS", "default": 7 },
  "timezone": "Europe/Amsterdam",
  "auth": { "roles": ["admin", "sales"], "trustedOrigins": { "$env": "TUNNEL_URLS", "split": "," } },
  "jobs": { "send-invoice": { "arguments": { "invoiceId": "bigint" }, "maxAttempts": 5 } },
  "writeHooks": ["queue-sent-invoice"]
}
```

JSON cannot branch on the command or compute a value; a config that needs to is written in TypeScript. `$schema` points the editor at the file's JSON Schema, which `@protobase/config` ships as `schema.json`, made from the same types as a TypeScript config. It completes and checks every key and value as it is typed, and offers `$env` where a setting takes text, a list, or only a number. Protobase itself leaves `$schema` out. Where a key holds the settings of a library underneath, such as `auth.socialProviders`, the schema takes any object, and the app checks it when it starts.

## One config per project

A project has one config file: one with both `protobase.config.ts` and `protobase.config.json` stops every command with an error that names both. A config cannot extend another itself; [extensions](#extensions) merge folders instead.

## Reading it

Every command reads the config, in a few milliseconds: reading it runs the config's file and what that file imports, and none of the project's code. A config may not load part of itself later: an `import()` in `protobase.config.ts` stops every command with an error that names it. Code belongs in the files below.

## Where the code is

Protobase loads each file below only when the app needs it, never while the config is read. Sign-in's hooks in `auth/hooks.ts` get the app's database, `{ db }` (Kysely, as jobs get it), as their last argument; a write hook gets the write's transaction. A job named in the config without its `jobs/<name>.ts`, or a write hook without its `hooks/<name>.ts`, stops the app at start with an error that names the file.

The resources and roles have no key of their own:

| File | What it holds | See |
| --- | --- | --- |
| `config/index.ts`, `config/<dir>/ui.ts` | the resources, views and pages, and the [webhook subscriptions](/reference/webhooks/), as exports | [Data config](/reference/data-config/) |
| `config/roles.ts` | the `roles` export (or the default export), made with `defineRoles` | [Access](/reference/access/) |
| `functions/<name>.ts`, or `functions/<name>/index.ts` for a function of several files | an API function, as its default export; a file or folder whose name starts with `_` or `.`, a test and a `.d.ts` are not functions | [API functions](/guides/api-functions/) |

The other files belong to an option, and are described with it:

| File | Option |
| --- | --- |
| `auth/hooks.ts`, `auth/mailer.ts` | [`auth`](/reference/config/sign-in/#auth) |
| `auth/authenticate.ts` | [`authenticate`](/reference/config/sign-in/#authenticate) |
| `hooks/<name>.ts` | [`writeHooks`](/reference/config/api/#writehooks) |
| `hooks/error.ts`, `audit/queue.ts` | [Code of the API](/reference/config/api/#code-of-the-api) |
| `assistant/tools.ts` | [`assistant`](/reference/config/admin-app/#assistant) |
| `mcp/tools.ts` | [`mcpEndpoint`](/reference/config/api/#mcpendpoint) |
| `jobs/<name>.ts` | [`jobs`](/reference/config/jobs-and-events/#jobs) |
| `derived/<resource>.<name>.ts` | a resource's [`.derived()`](/reference/derived/#declaring-a-derived-value) |
| `webhooks/owner-roles.ts` | [`webhooks`](/reference/config/jobs-and-events/#webhooks) |
| `workflows/saved-by-roles.ts` | [`workflows`](/reference/config/jobs-and-events/#workflows) |
| `workflows/plugins/<name>.ts` | [`workflows.plugins`](/reference/config/jobs-and-events/#workflowsplugins) |
| `notifications/store.ts`, `notifications/history-store.ts`, `notifications/senders.ts` | [`notifications`](/reference/config/jobs-and-events/#notifications) |
| `files/<name>.ts` | [`files.providers`](/reference/config/files/#filesproviders) |

## Extensions

`protobase dev --extend <dir>` and `protobase build --extend <dir>` merge an extension's folder into the app, before the project, and so do `protobase migration`, `protobase ios` and `protobase android` with the same option. The extension's folder has a config and code of its own, found by the same paths in that folder; its config is a `protobase.config.ts`, since an extension's `protobase.config.json` is not read.

| What | How it merges | The same name twice |
| --- | --- | --- |
| resources, views and pages of `config/` | all kept | an error naming both folders |
| user menu | at most one among all folders | an error |
| assistant tools of `assistant/tools.ts` | the extensions' first, in order, then the app's | an error naming the tool and both folders |
| MCP tools of `mcp/tools.ts` | the extensions' first, in order, then the app's | an error naming the tool and both folders |
| `jobs`, functions, file providers (`files.providers`) | all kept, by name | an error naming the name and both folders |
| workflow plugins of `workflows/plugins/` | all kept | an error naming the plugin and both sources |
| `files.types` | all kept, by type | an error naming the type and both folders |
| `files.trustedHosts` | all kept | |
| the other keys of `files` | each the app's own; otherwise the last config that sets it | |
| `writeHooks` | all run, in the same order | |
| `config/roles.ts`, `auth/authenticate.ts`, `audit/queue.ts`, `hooks/error.ts`, `webhooks/owner-roles.ts`, `workflows/saved-by-roles.ts`, `notifications/*.ts` | the app's own; otherwise the last extension's | |
| `auth/hooks.ts`, `auth/mailer.ts` | those of the last folder whose config sets `auth`; otherwise the app's | |
| every other key (`auth`, `authenticate`, `assistant`, ...) | the app's own; otherwise the last config that sets it | |

Errors name an extension by its folder. Nothing is namespaced, so a collision is always an error, never a silent override. Names starting with `protobase_` (tools) belong to Protobase's own extensions, such as `protobase_cloud_create_proposal`; give yours other names.

---
title: CLI
description: Every protobase command, from scaffold, doctor, dev, build, build-serve and serve to users, organizations, token and skill.
---

The `protobase` command comes with `@protobase/cli`. Install it globally, or in a project next to the packages its config imports:

```sh
bun add --global @protobase/cli                    # the protobase command for every bundled project
bun add --dev @protobase/cli @protobase/config @protobase/schema @protobase/layout @protobase/server @protobase/ui
bun run protobase <command>                        # from the project, config folder defaults to ./config
bun run --cwd tests/apps/erp protobase <command>   # in this repository, for an example
```

Listed in `devDependencies`, as the presets list them, or not at all, the packages make the project bundled: whichever CLI runs supplies them, so a global CLI runs a project with nothing installed. Listed in `dependencies`, they lock it to the installed copies. See [Bundled and locked projects](/reference/versioning/#bundled-and-locked-projects).

Any package manager installs it, and the command runs on Node or on Bun: `npm install` and `npx protobase <command>` work the same. The bin starts with `#!/usr/bin/env node`, so where Node is installed `bun run protobase` starts it on Node, unless the project's `bunfig.toml` sets `[run] bun = true`, as the presets' does. `protobase --version` (or `-v`) prints the Protobase version. Before any command runs, the CLI checks that the version specifier the current directory's `package.json` lists the Protobase framework packages at holds its own version, and stops with an error naming both when it does not (see [Versioning](/reference/versioning/#bundles-and-runtimes)). That is the CLI's one version check. The framework version check applies to projects that list framework packages. In a locked project that has its own `@protobase/cli` installed, a CLI installed elsewhere, globally, in CI or in an image, hands the command over to that one before anything else, with a line on stderr naming its version, so the project runs on the version it is locked to.

## How it runs

The published `@protobase` packages are built with [tsdown](https://tsdown.dev) to ES modules and type declarations in `dist`. The server, schema, query, layout, workflows and workflow plugins load shared bundles by default. A loader that needs one file per source module can enable the `protobase-unbundled` export condition for the whole process, for example with `node --conditions=protobase-unbundled`. Use the same conditions for the app and its dependencies so they share classes and registries.

The installed `protobase` command (`bin/protobase.mjs`) runs `dist` on Node 22.12 or later, or on Bun. The commands that read the project's own TypeScript, such as `users` and `doctor`, import it directly on Bun and through Vite's module runner on Node, which cannot resolve its extensionless imports; `dev` serves it with Vite and `build` bundles it.

In this repository nothing needs a build: the packages' `exports` point at `src`, and the workspace's `protobase` is `bin/protobase-source.mjs`, which imports `src/index.ts`: Bun loads it itself, Node through [tsx](https://tsx.is). `bun run build` builds every package to `dist`.

### In another process

A process that runs many commands, such as a deploy, can run them without starting the CLI each time. `@protobase/cli/runner` exports one function for that; `@protobase/cli/auth` exports the other one a script may call, `loadProjectAuth`, which builds the project's sign-in as the `users` commands do (see [Auth](/reference/auth/#first-run)). `@protobase/cli/scaffold` is [`scaffold`](#scaffold) as functions, for `npm create protobase <database-url>`, which loads it from the project it installed: `listTables`, `runScaffold` and `asking`, its column prompt on a question function of the caller's. `@protobase/cli/postgres` installs, starts and stops [the PostgreSQL](#the-projects-own-postgresql) `protobase dev` runs without a `DATABASE_URL`, for the Windows trial too. Nothing else of the CLI is exported:

```ts
import { runCommand } from '@protobase/cli/runner'

const { exitCode, stdout, stderr } = await runCommand(['doctor', '--env', 'DATABASE_URL'], { cwd: '/srv/app', env: { DATABASE_URL: url } })
```

- `cwd` is the folder the command runs in, and `env` its whole environment, as a child process gets them. Both default to the current process's. `stdin` is what the command reads from stdin, by default nothing.
- Commands run one at a time, since they share the process's working folder, environment and output. Each puts them back when it ends.
- The CLI and its packages stay loaded, so only the first command pays for loading them. On Bun the project's own files are loaded again for each command, so a command sees them as they are when it starts.
- `dev`, `serve`, `worker`, `ios` and `android` run until a signal or start a device, so the runner refuses them; start them as a process.
- A command that ends with an exit code returns it rather than ending the process. Database pools a command opens for the project close once idle.

The serve runtime is bundled by `protobase build-serve` into one JavaScript file for Bun, so production needs neither `node_modules` nor the CLI (see [serve](#serve)).

`scaffold` and `doctor` read the database with `default_transaction_read_only = on`, so they can never write, and so does `dev`'s check of the connection. The commands that manage the app's data do write: `users`, `organizations`, `encryption apply`, `files cleanup` and `import supabase`.

## `scaffold`

```sh
protobase scaffold [connection string | --env VAR] [target] [options]
```

Without a connection string or `--env`, the URL is `DATABASE_URL`, from the environment or the nearest `.env` at or above the current directory, as `dev` reads it. `target` is `all` (default), `schema`, `schema.table` or `schema.table.column`. Tables are introspected from `pg_catalog`; `config/<resource>/data.ts` is created or extended. A table that a written one points to with a foreign key is written too, outside the target or excluded, unless it has a resource already, since the app refuses a relation to a resource it does not have; a line names each.

Protobase's own tables are left out, since they hold password hashes, OAuth tokens and signing keys: the auth store, which is the `auth` schema or another schema with the store's `auth_steps` table, or with Better Auth's `session`, `account` and `verification` tables whose sessions point at a user table (in `public`, only the tables of the store's [migrations](/reference/auth/#migrations) and that user table, whatever it is called), pg-boss's `jobs` schema, and the `migrations` schema whose `applied` table records the migrations applied. A line names each one skipped. The auth store is left out whatever the target names; a target naming the `jobs` or `migrations` schema scaffolds it anyway. A resource an earlier run made over one of them gets a warning to remove it, and `dev` and `serve` refuse to start with a resource over the auth store.

| Option | Effect |
| --- | --- |
| `--env <variable>` | read the connection string from this variable instead of `DATABASE_URL` |
| `--config <dir>` | config folder, default `config` |
| `--yes` | accept every proposal, no prompts (required without a TTY) |
| `--dry-run` | print a diff, write nothing |
| `--ui` | also write `ui.ts` (`.names()` and `.list()`); the list never shows a secret-like column (`password`, `hash`, `token`, `secret`, `salt`, `otp`, `private_key`, `api_key` in its name) |
| `--ui-list`, `--ui-section <names\|list>` | write only those `ui.ts` sections |
| `--exclude <schema[.table]>` | skip tables, repeatable |

`npm create protobase <database-url>` runs it in the project it makes, on the tables you pick there (see [On an existing database](/getting-started/#on-an-existing-database)).

Interactively, each new column shows its proposal: accept, accept all (this one and every one after it, without asking), edit (name, type) or ignore (writes `field: null`; key columns cannot be ignored).

The list `--ui` writes shows five columns at most: the key unless it is a uuid, up to two relations, then the other fields but long text, json and audit timestamps. It sorts newest first by a sortable `created_at` (or `inserted_at`, `createdAt`, ...), else by another sortable date or timestamp, else not at all.

### Inference

| Database | Field |
| --- | --- |
| `int2`, `int4` / `int8` | `f.integer()` / `f.bigint()` |
| `numeric(p,s)` | `f.decimal({ precision, scale })` (unconstrained: 38, 9) |
| `text`, `varchar`, `bpchar` | `f.text()` |
| `bool`, `date`, `timestamp(tz)`, `uuid`, `json(b)` | `f.boolean()`, `f.date()`, `f.timestamp()`, `f.uuid()`, `f.json()` |
| Postgres enum, or a `CHECK (col IN (...))` on text | `f.enum([...])` |
| foreign key | `f.relation('<resource>')`, `.columns([...])` for a composite key (on its first column) |
| anything else (`ltree`, arrays, ...) | `f.text().readOnly()` |

- `NOT NULL` absent: `.optional()`. Literal default: `.default(v)`.
- Computed defaults (function, sequence, expression, `GENERATED BY DEFAULT` identity): `.dbDefault()`. It also gets `.readOnly()` when the column is an identity column, a primary-key column, or an audit timestamp (`created_at`, `inserted_at`, `updated_at`, `modified_at`, or the same in camelCase, such as `createdAt`); other computed defaults, such as `order_date DEFAULT current_date`, stay editable. `GENERATED ALWAYS` identity and generated columns are only `.readOnly()`.
- Leading column of a non-partial index: `.filterable()`; of a btree: also `.sortable()`. Not applied to json.
- The text field that names a record (`name`, `title`, `number`, `sku`, `email`, `code` or `description`, else the first text field) becomes the resource's `.search(...)` when a non-partial pg_trgm index (`gin_trgm_ops` or `gist_trgm_ops`) serves it, so the [global search](/reference/client/#global-search) finds its records by name. Without one the API would refuse the search, so it is left out; add the index and run `protobase scaffold` on a new resource, or add `.search` by hand.
- Key: primary key (composite supported), else the first unique index with only `NOT NULL` columns, else the table is skipped with a warning. <gap>A table that points to a skipped table without a key cannot start, as writing its foreign key as a plain field instead of a relation is not implemented; `doctor` reports the relation.</gap> A view or materialized view is skipped with a warning too, as Postgres knows no key for it: declare a resource over one by hand.
- `deleted_at`, `removed_at`, `archived_at` (nullable timestamp/date) become `.softDelete`; `organization_id` and `tenant_id` become `.tenant`.
- Unique indexes are listed in the doc comment above the resource.
- Field names are the column names in snake_case; `.column()` is written only when the schema builder's default mapping would not give the column back (always for `hr."EMP_MASTER"`).
- Resource names are the table name in snake_case, prefixed with the schema on collisions, and exported under their camelCase name (`export const orderLines = resource('order_lines')`). Names already in `config/` win.

### Re-running

Existing `data.ts` files are edited with ts-morph: only columns that are neither declared nor `null` are added, at the end of `.fields({...})`. Nothing else is rewritten, and key, soft delete and tenant calls are only written when a resource is created. `ui.ts` gets only missing sections. `config/index.ts` gets exports for resources created in the run (all resources when it does not exist yet), each table after the tables its foreign keys point to and otherwise by name, so the sidebar, and the table the app opens on, start with tables others refer to; existing lines are never touched. A run with nothing new changes nothing. `schema.table.column` on an unscaffolded table scaffolds the whole table.

### Drift report

After each run, declared fields are compared with the database: a column that no longer exists, a type that no longer fits (a relation fits `integer`/`bigint`/`uuid`/`text`, `currency` and `country` fit `text`), or different enum values. Each entry carries a suggested replacement. Drift is reported, never applied.

## `doctor`

```sh
protobase doctor [connection string | --env VAR | --without-database] [--config <dir>]
```

The URL comes as for [`scaffold`](#scaffold): the connection string, the variable `--env` names, or `DATABASE_URL`, each also read from the nearest `.env`.

A config that exports no resource fails, as one that lost its resources by mistake, unless `protobase.config.ts` says the app has none with [`resources: 'none'`](/reference/config/app/#resources); one that says so and exports a resource fails too.

Imports `config/index.ts` and the views of `config/*/ui.ts`, as the config module has them by convention, with the CLI's own `@protobase` packages, as `serve` gives the bundle, and checks every exported resource against the database, with the resources Protobase adds by what `protobase.config.ts` (read with `command: 'tool'`) and the resources enable: the [webhook](/reference/webhooks/#subscriptions-in-the-admin-app) ones of `webhooks`, Failed jobs, [Activity](/reference/history/) and [Comments](/reference/comments/). The tables [`migration`](#migration) writes for those have every index their reads need, so after the project's migrations they pass; a read of theirs that lacks an index, as on a table an earlier version wrote, is an error and doctor exits 1 until you run `migration` and apply what it writes:

- error: missing table or column, field type that does not fit the column (a file field needs a text column), table without a usable key, configured key not backed by a unique index, `.openExisting()` fields that are not the columns of a unique index, relation to a resource the config does not declare, a [lookup field](/reference/data-config/#lookups) of the one record of another resource without a unique index on the relation it reads that record by
- error: a read the [scan guard](/reference/api/#safety) refuses, because no index serves a column it filters, sorts, searches or counts by. Doctor reads each table's indexes from the catalog, as the server does, and judges with the scan guard's own rule every read the API takes and the app makes: a filter on each `.filterable()` field, a sort by each `.sortable()` one, `search()` over the search fields, a role's own records (`.owner()`), the names a relation shows and the linked records a lookup field reads, judged against the linked table; each view's list in its order and with the filter it opens with, its filter widgets and their counts, its chart, its map, board, calendar and timeline, its card photos, its order by hand, its related sections, galleries and charts, its named lists, its recent records and a saved search's new records; and each read of a [composed page's read plan](/reference/layouts/#how-a-page-reads-its-data): its blocks' lists, counts and aggregates, a `Chart`'s grouped and split fields, a nested list's `limit_per`, and the outer read each `related()` term carries with its own filter and order. Each error is an index to add, with every request that needs it and where it comes from:

  ```
    error   agencies: no index serves the column "name", so the API refuses:
              GET /agencies?order_by=name asc ("name" is sortable; the agencies list's order)
            fix: create index on "market"."agencies" ("name");
  ```

  Reads are judged as the scan guard's default `reject` mode judges them, for a role that reads every row, such as admin; other access rules are code doctor does not run. A resource on a plain view or a foreign table is not judged, as the scan guard does not judge it.
- error: a read of those that sorts by a field that is not `.sortable()`, which the API refuses with a `400` whatever the indexes: a list's order, from its view's `sort` or the order the app picks itself, such as a calendar's or timeline's start, a recent-records `orderBy`, a related section's, gallery's or page block's `sort`. One error per field, with every request that sorts by it:

  ```
    error   seller: name: not sortable, so the API refuses:
              GET /seller?order_by=name asc (the seller list's order)
            fix: mark "name" .sortable() in data.ts, or sort the list by a sortable field
  ```
- error: a view whose records [stand in for another resource's](/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view), such as a "My calls" resource whose rows open the call: list that resource with a filter instead
- warning: a file field whose column no index looks files up in, so each [file cleanup](/reference/files/#deleting-files) reads every row of the table before it deletes a file. The fix is an index on the file without its query part, which a partial index cannot be, as soft-deleted rows still hold their files:

  ```
    warning photos: no index looks up the files of "photo", so each file cleanup reads every row of the table to check that none holds a file it deletes
            fix: create index on "photos" ((split_part("photo", '?', 1)));
  ```
- warning: more than one of the app's resources on one table, as one is then usually [a subset of the other](/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view). Only doctor reports it; the app still builds and starts:

  ```
    warning billing_profiles, billing_details: 2 resources on the table billing.billing_profiles, so the filters, actions and links of one do not apply to the records of another
            fix: keep one resource and show each subset as a filtered view of it: https://docs.protobase.net/reference/ui-config/#a-subset-of-a-resource-is-a-filtered-view
  ```
- warning: enum values differ

When the config has no errors, doctor then builds the app from `protobase.config.ts` and its own `config` folder, whatever `--config` names, as [`serve`](#serve) does and runs the server's startup checks of the database, and stops with the server's own message at the first one that fails: an auth store behind this version, a resource over a table of the auth store, [events](/reference/events/), [history](/reference/history/) or live updates without their triggers, a missing [comments](/reference/comments/#the-table) table, [rollup and formula fields](/reference/data-config/#rollups-and-formulas) without their columns or triggers, and a jobs, webhooks, workflows, notifications, status or user tables schema that is missing or behind. A change that passes doctor so starts. Sign-in is built only to read its store, so doctor needs neither `PROTOBASE_URL` nor `PROTOBASE_SECRET`. The one startup check doctor leaves out is the [model key](/reference/ai/#the-model) of AI fields and actions, which belongs to the environment the app runs in.

Without a connection string, `--env` or `DATABASE_URL`, doctor stops and names `--without-database`. With that flag it connects to nothing and checks what the project alone tells:

| Check | Without a database | With one |
| --- | --- | --- |
| Relations to a resource the config does not declare, sorts by a field that is not `.sortable()`, more than one resource on one table | yes | yes |
| The triggers, `capture()`, outbox and history table of resources with events, history or live updates | from `db/migrations/*.sql`, for each resource whose table a migration creates | from the record of migrations |
| The sign-in store `protobase.snapshot.json` records against the config's, as [`migration check`](#migration) compares them | yes | from the store itself |
| The server's build of the app, such as an owner field that must hold sign-in's user ids | yes | yes |
| Tables, columns, types and keys; indexes for the reads; [user tables](/reference/user-tables/); the other startup checks of the database | skipped | yes |

From the migrations, a resource passes when they create its table, `capture()` in the changes schema and the outbox, the history table when it keeps history, and a trigger of each name the change capture writes on its table, or when `protobase.snapshot.json` records the change capture in that schema with the resource's triggers, and the history module when it needs it, which `protobase migrate` makes; a missing one fails, naming the resource. Statements are matched by name in the files, in any order, so a trigger a later migration drops or one created in dynamic SQL is judged only with a database. A resource whose table no migration creates, as in an app on a database of its own, is left to the database. <gap>Doctor cannot judge the jobs, comments, webhooks, workflows, notifications, status, rollup and other feature schemas without a database because reading their versions from the migration files is not implemented.</gap> Doctor ends with the checks it skipped:

```
Skipped without a database:
  the tables, columns, types and keys of the resources, and the indexes their reads need
  the server's startup checks of the database's schemas, but for the change capture of the resources whose table a migration creates
  the change capture of notes, whose table no migration creates
```

Exit code is 1 when there are errors. Run it after the project's migrations and before a new version serves, as a platform's deploy does: a read it fails is one the API would refuse once the version runs. `protobase build` needs no database, so the indexes are doctor's to check.

## `eject`

A table is taken over from the command line alone, keeps its name and stays in `user_tables`.

```sh
protobase eject [connection string | --env VAR] <table>... [--config <dir>] [--dir db/migrations]
```

Takes [tables users added](/reference/user-tables/) over as code. The URL comes as for [`scaffold`](#scaffold). For each table named, as its definition names it, it writes `config/<table>/data.ts` and `config/<table>/ui.ts` with scaffold's renderers, exports them from `config/index.ts`, and writes one migration in `--dir`, `NNN_eject_<tables>.sql`. It only reads the database.

- **`data.ts`** is a resource of the same name over `user_tables.<table>`, where the table stays: the fields of the definition as the server serves them, filterable, sortable and searched where the table's indexes serve them, a text field at most 500 characters, and every operation the admins' alone, with `.explicitGrants()`. A column the definition has no field for is written as `field: null`.
- **`ui.ts`** has the definition's singular and plural label, its title field, each field's label, a long text field multiline, and the list `scaffold --ui` writes.
- **The migration** makes each table as the catalogue has it: `create schema if not exists`, `create extension if not exists pg_trgm` when an index needs it, `create table if not exists` with the columns and constraints, and `create index if not exists` for each index, by its name. On the database the table is in it changes nothing and moves no row; on an empty one it makes the same table.

Then it runs [`doctor`](#doctor) on the config. When doctor reports an error in an ejected resource, or cannot load the config, every file is put back as it was and the command fails. It refuses a name no definition the server serves has, saying why the server leaves it out, and one a resource in `config/` has, or whose table one reads, already. It refuses a table that belongs to an [organization](/reference/user-tables/#organizations), which `scaffold` takes over instead.

```sh
protobase eject notes            # config/notes/data.ts, config/notes/ui.ts, db/migrations/NNN_eject_notes.sql
```

Deploy the change soon: until it serves, the admin app still adds fields to the table, which the new config does not have. Once it has deployed, [`migration`](#migration) writes the delete of the definition (see [Taking a table over as code](/reference/user-tables/#taking-a-table-over-as-code)).

## `dev`

```sh
protobase dev [--port <port>] [--env DATABASE_URL] [--cache-dir <dir>] [--allowed-hosts <hosts>] [--extend <dir>] [--no-jobs]   # run inside a project, e.g. bun run --cwd tests/apps/erp dev
protobase dev --api <url> [--port <port>] [--cache-dir <dir>] [--allowed-hosts <hosts>]   # the UI alone, on the API at <url>
protobase dev --ios [--target <id>] [dev's other options]   # also run the iOS app live, as protobase ios dev does
protobase dev --android [--target <id>] [dev's other options]   # also run the Android app live, as protobase android dev does
```

One port, two processes: Vite serves the admin app from `@protobase/ui`'s `src/app/` (`dist/app/` when installed; `index.html` and `main.tsx`, or `main.js`; the command fails with a clear message when they are missing) and hands `/api`, supabase-js's `/api/sb` included, to the Hono app from `createAdmin`, which runs in a process of its own; the CLI's process never loads `@protobase/server`. Open `http://localhost:<port>`; the API reference is at `/api/docs`.

- **Server package:** in a locked project, whose `package.json` lists framework packages in `dependencies`, the API's process loads `@protobase/server` from the project's `node_modules`; one that is not installed fails as with any missing package. A bundled project, which lists them in `devDependencies`, lists none or has no `package.json`, gets the CLI's own copies of every package the serve runtime supplies, the `@protobase` packages, `kysely`, `pg`, `react` and the rest of [the list](#the-config-module), for its files too, whatever it installed.

- **Secret:** a `PROTOBASE_SECRET` still set to the placeholder of `.env.example` (`change-me-...`) prints a warning once the server is ready: anyone who knows it can sign session cookies. `serve` refuses to start on a placeholder or a secret shorter than 32 bytes.
- **Database:** the URL comes from the variable named by `--env`, read from the environment or the nearest `.env` at or above the project. Without a `DATABASE_URL`, dev runs [the project's own PostgreSQL](#the-projects-own-postgresql) and gives the app its URL, as `DATABASE_URL` too; the startup message's `database` line says where its data lives and on which port, and dev stops it when it stops. A variable named by `--env` must be set. The connection is checked before anything starts; if it fails, the command names host, port and reason (and, when nothing listens there, points to its `db:up` script when it has one). The API connects with Kysely over the `pg` the config gets: the project's own when it is locked, the CLI's when bundled.
- **Port:** each project keeps its own port on this machine, in `.protobase/dev-port`, so its address and bookmarks stay the same from run to run. The first run without `--port` picks a random port from 10000 to 49151 that is free on both loopback addresses and keeps it; `--port <port>` serves on that port and keeps it for the runs after, so one run with `--port` changes it. The app listens on both `127.0.0.1` and `::1`, since `localhost` is either one depending on the runtime and the browser. When another process holds the port on either address the command stops before it starts and names that address; stop the other server or run once with another `--port`. With a `PROTOBASE_URL` on this machine at another port, sign-in refuses the app's pages, so the command warns once it is ready; unset, the app's `url` is the dev server's own address.
- **Cache:** Vite's dependency cache is `node_modules/.vite`; two dev servers sharing it can disturb each other's optimisation, so pass `--cache-dir` for a second one (the integration test does).
- **Login:** real sign-in only, with the config's `auth`, on by default, or its `authenticate` for tokens of an auth server elsewhere (see [protobase.config.ts](/reference/config/) and [Login with Better Auth](/reference/auth/)). A project with sign-in off and no authenticator fails at startup with a message pointing there, as does one with sign-in on and no `PROTOBASE_SECRET`, one whose auth store has not applied every migration of this version, naming them (see [`migrate`](#migrate)), one with a resource over a table of the auth store, and one with a resource whose [events](/reference/events/) or [history](/reference/history/) lack their triggers, or whose [comments](/reference/comments/) lack their table, or whose [rollup and formula fields](/reference/data-config/#rollups-and-formulas) lack their columns or triggers, which it checks again on every reload (see [`migration`](#migration)), and one with an [AI field or action](/reference/ai/#the-model) and no model key; there is no development login. The `login` line of the startup message says how to sign in: while the auth store has no users, it prints the exact command that creates the first admin, such as `bun run protobase users create you@example.com --generate-password` (the package manager that started `dev`, `npx` otherwise). Against a database that has users already, such as an app's hosted one, sign in as one of them or add one with a new email; its own password is set there. A `warning` line follows for each way the auth store's tables differ from what the app's sign-in needs, such as a column dropped by hand: the one place Protobase compares them, since `serve` reads the store's record of [migrations](/reference/auth/#migrations) alone.
- **Jobs:** with [jobs](/reference/jobs/) in the config it runs them in the API's process, once the jobs schema checks out (see [`migration`](#migration)); an edited job runs its new code from the next job on. `--no-jobs` runs none of them and delivers none of the app's [events](/reference/events/), webhooks or pushes, for a dev server on the database of a hosted app that already runs them; jobs are still enqueued, for that app to run, and the startup message says `jobs     off`.
- **Realtime relay:** for an app the relay serves, with [`realtime.relay`](/reference/realtime-relay/) and no `url` or with a live resource, it runs the relay for the app and its changes service beside it, Protobase Realtime and protobase-changes downloaded from their releases on first use, their sha256 checked and cached in the user's cache folder (`PROTOBASE_REALTIME_BINARY` and `PROTOBASE_CHANGES_BINARY` run builds of your own), on the database when it has logical replication, gives the app the relay's address and keys, and stops both with the dev server (see [Local development](/reference/realtime-relay/#local-development)).
- **Tunnels and other hosts:** Vite only answers `localhost` by default. `--allowed-hosts .trycloudflare.com,app.example.com` adds Host headers (a leading dot matches all subdomains). The API's WebSockets, such as an [API function](/guides/api-functions/#websockets)'s, pass the same check: an upgrade with another Host header is refused with `403`. Hot reload needs no extra setting: the Vite client takes protocol, host and port from the page, so behind an HTTPS tunnel it connects over `wss` on 443 as long as the tunnel forwards WebSockets.
- **Project discovery**, by convention: `config/index.ts` exports the resources (and views), and every `config/*/ui.ts` export that is not already exported by the index is added as a view. Each `functions/<name>.ts` (or `functions/<name>/index.ts`) is an [API function](/guides/api-functions/) at `/api/functions/<name>`. `protobase.config.ts` (or `protobase.config.json`) in the project root describes the rest as data, and the jobs, hooks and other code it names are found by their paths; see [protobase.config.ts](/reference/config/). Without it, the app runs on the defaults.
- **Layouts:** layout files are checked as they load, as `protobase build` checks them.
- **Theme:** the page links `/protobase.theme.css`, which the dev server answers from the project's [theme](/reference/theme/), checked as the build checks it, on every request, so an edit shows on the next reload. It links `/protobase.favicon.svg` too, the project's [favicon](/reference/theme/#logo-and-favicon) or a neutral mark, and `/protobase.apple-touch-icon.png`, which it answers with the PNG [icons](/reference/app-identity/#the-icons) the project has.
- **Extensions:** `--extend <dir>` merges an extension's config in, to try one out; its files reload like the project's. With `--api`, which runs no API, it is refused, but where the command runs a native app as well, whose mobile section, notifications and sign-in it gives.
- **Hot reload:** server code, data configs, `ui.ts` views, layouts and the config are loaded through Vite's SSR module graph, and the config is read again with each rebuild. A change inside the project (or, in this repository, in `packages/server`, `packages/query`, `packages/schema`) rebuilds the API on the next request without a restart; `/meta` and `X-Meta-Version` change, so open tabs refetch. The database pool survives reloads. Newly added `ui.ts` files appear after the next change inside the project.

### The project's own PostgreSQL

Without a `DATABASE_URL` in the environment or `.env`, `protobase dev` runs a PostgreSQL 18 of the project's own, its data in `.protobase/postgres` in the project, which `npm create protobase` leaves out of git. A set `DATABASE_URL`, such as one pointing at the Postgres a `db:up` script starts in Docker, keeps it out of the way.

- **Install:** the first run downloads the binaries for this machine, Linux, macOS or Windows on x64 or arm64 (Windows on arm64 runs the x64 build), from the npm package `@embedded-postgres/<platform>` at a pinned version, checks the tarball against the integrity the npm registry lists for it, and keeps them in the user's cache folder (`protobase/postgres/` in `~/.cache`, `~/Library/Caches` or `%LOCALAPPDATA%`) for every project. PostgreSQL does not run as root, so neither does this.
- **Data:** the first run makes the data folder with `initdb`, in UTF-8, with a superuser `protobase` whose password, made at random, is kept in `.protobase/postgres/password`; the app's tables go in its database `app`. The server's log is `.protobase/postgres/postgres.log`. Deleting `.protobase/postgres` while nothing runs starts the project over on an empty database.
- **Server:** it listens on `127.0.0.1` alone, on a port that is free when it starts, with `wal_level = logical` and room for 10 replication slots and 10 WAL senders, which reading changes from the [write-ahead log](/reference/events/#what-the-write-ahead-log-carries) needs.
- **Other commands:** once `.protobase/postgres` exists, which `protobase dev` and `npm create protobase` make, the commands that read `DATABASE_URL` without one set, `scaffold`, `doctor`, `run` (so a seed script gets it as `DATABASE_URL`), `migrate`, `migration`, `users`, `organizations`, `token`, `buckets`, `effects`, `eject`, `files`, `encryption` and `import`, use it too, unless given a connection string or an `--env` naming another variable. Without that folder they fail as before, so a CI job missing its `DATABASE_URL` never migrates a throwaway database.
- **Sharing:** dev and these commands share the one server, the first to need it starting it. The server stops when the last of them ends, on Ctrl+C or SIGTERM too: when a seed script that started it ends while dev still runs, it stops with dev. One started otherwise, such as with `pg_ctl`, is left running. The dev server serves no file of `.protobase/postgres`, and the API does not reload as the server writes there.

### UI only

Sign-in with a passkey or an outside provider, such as Google, belongs to the instance's own address and does not return to the dev server; sign in with an emailed code or a password. Safari keeps no cookie of an `https` instance on `http://localhost`; use Chrome or Firefox.

`--api <url>` serves the admin app with the project's theme and icons, hot reloaded as above, and hands every request the API process would answer (`/api`, `/.well-known/webauthn`, the OAuth discovery documents and `/protobase.sw.js`), its WebSockets included, to the Protobase app already running at `<url>`, such as `https://staging.example.com` or another `protobase dev`. Nothing reads a database or the project's config: no `DATABASE_URL`, no `PROTOBASE_SECRET`, no migration checks and no jobs, and resources, roles and data are the instance's. Change the theme and icons here, and the config, its views and trees included, where the instance runs.

- **Checked at start:** the instance must answer `/api/meta` with an `X-Meta-Version` header, as every Protobase app does; otherwise the command names the URL and what came back. `<url>` is an origin, without a path.
- **Sign-in:** sign in as a user of the instance. Requests from the dev server's own pages reach it with its own Host, Origin and Referer, so its origin checks pass; a request from any other site keeps its own origin, which the instance refuses. Its cookies come back without their `Domain`, for `localhost` to keep, and a redirect to its own address becomes a path on the dev server.

### Extending a config

`--extend <dir>` (repeatable) merges an extension's folder into the app before the project: its config and the code its paths find, the same as the project's. How each part merges, and what a name defined twice does, is in [Extensions](/reference/config/#extensions).

## `build`

```sh
protobase build [--out dist] [--bun] [--extend <dir>] [--source-maps] [--strict]   # run inside a project, e.g. bun run --cwd tests/apps/erp protobase build
```

Writes the project's deploy bundle, the folder a deployment ships:

```
dist/
  protobase.config.js       the config module for serve
  migrations/               the project's db/migrations/*.sql, which the runtime's migrate applies; only with some
  node_modules/             the packages it loads from disk, only when it imports native add-ons
  public/
    index.html, assets/     the admin app: the shell, the same for every project
    protobase.sw.js         the shell's service worker (see Installable app)
    protobase.theme.css     the project's theme, checked and minified; empty without one
    protobase.favicon.svg   the project's favicon; a neutral mark without one
    protobase.*.png         the project's PNG icons, the ones it has (see App identity)
    frames/                 each frame element's page, named by its hash, only with some (see Frames)
    release.json            the mobile app's signed JSON binding (see Mobile releases)
    release.json.sig        the binding's detached signature
  protobase.bundle.json     the manifest
```

The output folder is not emptied; `public/`, `migrations/` and `node_modules/` are replaced on every build. `migrations/` and `node_modules/` are deleted only when the previous build's manifest names them, so a build into a folder with a project's own `node_modules` fails instead. Of the project's server code only the config folder runs at build time, `config/index.ts` and `config/*/ui.ts` with what they import; the build reads `protobase.config.ts` (with `command: 'build'`) but builds nothing it describes, so it needs no secrets and no database. It is loaded once in Node to check each view against its resource: a filter widget or the chart on a field that is not `.filterable()`, a list sorted by one that is not `.sortable()`, or a list search on a field outside the resource's `.search(...)` fails the build, naming the view and the field, since the API would refuse it once a page asked. Whether an index serves those reads needs the database, which [`doctor`](#doctor) checks.

A token the [theme](/reference/theme/) sets that the app does not read prints a `warning:` line, a likely typo; the build still succeeds.

By default the bundle runs on Node and on Bun. `--bun` makes it a bundle for Bun only, as the Protobase images and the cloud serve it: Bun's bundler writes the config module (see [the config module](#the-config-module)), so the build needs `bun` on `PATH` and fails without it.

### Mobile releases

With a `mobile` section and `PROTOBASE_MOBILE_SIGNING_KEY` in its environment, `build` writes the [mobile app](/guides/mobile-app/)'s release beside the app's files, `public/release.json` and `public/release.json.sig`, for its [live updater](#the-live-updater), so the app gets UI changes without a store release. Without the key it writes none, and the app's binaries do not update. The release lists the app's public files as built. Serve them and the JSON at the app's origin, with the signature in the JSON response header.

- `PROTOBASE_MOBILE_SIGNING_KEY` is an RSA private key of at least 2048 bits, PEM, its newlines real or written `\n`, from [`mobile keys`](#mobile-keys), the private half of `mobile.publicKey`; another kind of key, or a shorter one, stops the build. It is a secret of the build, which the server never reads.
- `release.json` is the indented UTF-8 object `{ "manifest", "order", "appId", "fingerprint" }`. The signature in `release.json.sig` is lowercase hex of RSA PKCS#1 v1.5 with SHA-256 over `protobase-mobile-release`, one LF, and the exact JSON file bytes. `manifest` lists the app's files as `{ "href", "checksum", "sizeInBytes" }`, the checksum its SHA-256 in hex. `order` is the bundle manifest's `builtAt` in ms, `appId` is `mobile.appId`, and `fingerprint` describes the binary's native packages, plugins and push configuration. The release's id is the first 16 hex digits of SHA-256 of `release.json`. Both metadata names are reserved at the root, regardless of case. The build refuses paths that differ only in case, more than 10,000 files, paths longer than 1024 bytes, files over 64 MiB, and files over 256 MiB in total.
- Its `index.html` names no API origin: the app adds `<meta name="protobase-api-origin">` to the page as the web view loads it, from `plugins.ProtobaseAuth.apiOrigin` in the binary's settings, for its own files and every release alike. A page it cannot add it to stops the build.
- A host sends `Protobase-Release-Signature` with the exact contents of `release.json.sig` and `Cache-Control: no-cache` on `release.json`. It may cache the hashed `assets/` for good. `protobase serve` configures these headers automatically. See [serving and verifying a mobile release](/guides/mobile-app/#serve-and-verify-a-mobile-release). With [a shell of its own](#serve), it serves that shell to an app with a `mobile` section too, and the release that shell's folder carries: its `release.json` and every file that names, byte for byte, with its own signature header. A shell folder without one answers 404 for `release.json`, never the bundle's, which names the bundle's copy of the shell, so the binaries keep the files they run.
- The app, on Android and iOS alike, fetches `release.json` from its API origin itself, follows no redirect, and takes it only when it is signed with the key the binary pins and names this app and this binary, and its order is above the binary's own files' and not below the highest it downloaded. A release it holds already, by its id, it downloads no more. Of any other it downloads every file, each at `<origin>/<href>` under a path inside the release, which must hash to what the manifest lists and be no larger; one that does not drops the release until the next check. It runs a downloaded release only above the running one's order. It verifies the stored statement and signature again and checks that the folder contains only the two metadata files and the files listed in the manifest. It never takes a release at or below the build time of its own files, which `protobase ios` and `protobase android` record in the binary, so a reinstalled app is not taken below them, and a release built before the binary is not taken. <gap>A phone cannot take a rollback of the app's files before a later build, because ordering releases by an explicit release number is not implemented.</gap> <gap>An app with no download recorded, such as after a reinstall, cannot refuse a genuine signed release older than the latest but newer than its own files, because a signed record of the latest release is not implemented.</gap>

#### The live updater

An Android or iOS app built with `mobile.publicKey` updates itself from the origin it calls, and never shows that it does. Launch waits on nothing: the app starts on the release it set next earlier, or its own files. The shell has the updater fetch `release.json` in the background each time the app comes back to the foreground and, while someone is signed in, once the app has drawn, every 15 minutes while it is in view and when the server's Protobase version changes under an open page. When it names a release the app does not hold, the updater downloads every file of it, and the app runs it at the next cold start. The session stays in the device's cookie store, so the user stays signed in across the switch.

- The splash screen stays up from launch until the app draws past its loading screens, the sign-in check and `/meta`, so someone signed in sees the page from the start cache as it goes. It covers each reload into a release the same way.
- Right after someone signs in on the app, before it opens, the app takes the origin's release and reloads into it, on the same page. Past 20 seconds it opens on the files it runs, and the download goes on for a later start or return.
- Coming back to the foreground after 5 minutes or more away, the app reloads into a release it downloaded, then returns to the page and scroll position it showed. It does not while a guard holds unsaved changes on the page, or when it was away for less. The app shows no prompt that it was updated: a reload would only start the files it runs again, so it checks for the origin's release instead. A push tapped while the app reloads opens its page once the release has drawn.

- Once the shell has drawn, it tells the updater the release started. A release that does not within 30 seconds goes back to the app's own files at once and is never taken again.
- No answer, any status but 200, or a `release.json` or file the updater refuses changes nothing: the app keeps the files it runs, and takes the release again at its next check.
- The binary pins the public key: a new key needs a new store release, and a build whose `PROTOBASE_MOBILE_SIGNING_KEY` is not its private half writes releases the app refuses.

`protobase build` writes the release with `@protobase/server/mobile-release`, which loads none of the rest of the server, so a tool that builds an app's files another way can write the same release:

- `nativeFingerprint(native, plugins, { push })`: the release's fingerprint, from the manifest's `native`, `mobile.plugins` and `mobile.push`, `false` when the manifest names none. A tool that leaves `push` out matches no binary of an app with `notifications()`. It is a contract across versions: a binary one Protobase release built is matched by a release another one writes.
- `apiOriginMetaOffset(page)` and `appPageProblem(page)`: where in the `spa` page's bytes the app adds the API origin, right after its `<head>` start tag, and why it cannot. The page must start with `<!doctype html>`, an optional `<html>` tag and its `<head>` tag, with only whitespace and plain attributes between them. For any other page `protobase build` writes no release and stops, and so do `protobase ios` and `android`.
- `composeRelease(files, { key, order, appId, fingerprint })`: `{ bytes, signature }` for the app's `{ href, content }` files. Write the bytes to `release.json` and the signature string to `release.json.sig`. Use `key` to sign, the build time in ms for `order`, and the manifest's `mobile.appId` for `appId`.
- `readSigningKey(env)`: the signing key in `PROTOBASE_MOBILE_SIGNING_KEY` of the env object given, `undefined` without one.

### Source maps

`--strict` fails the build on what it otherwise warns of in the config folder's layouts: a bare name that more than one record around it has, which reads the nearest (see [Paths and scopes](/reference/layouts/#paths-and-scopes)).

`--source-maps` writes a source map beside each script of the shell, `assets/<name>-<hash>.js.map`, for an error tracker to read the browser's stack frames with. Each script ends with a `//# debugId=<uuid>` comment, and its map carries the same `debugId`; the scripts name no map, but a host serves the maps with the rest of `public/` unless it moves them out. The shell's maps come prebuilt in `@protobase/ui`'s `dist/shell-source-maps/`. Without the option the bundle has no maps.

### Extensions

`--extend <dir>` (repeatable) adds an extension to the bundle without touching the project's files: a folder with a `protobase.config.ts`. Its config and the code its paths find go into the config module beside the project's, merged before the project's own when the bundle is served, in the order given (see [Extensions](/reference/config/#extensions)). A host adds its own dock assistant tools (`assistant/tools.ts`) and MCP tools (`mcp/tools.ts`) to every app it builds this way.

- The extension's imports of `@protobase/*` resolve from the project, so it runs on the app's own versions. Everything else it imports resolves from its own folder and is built into the config module.
- Its server code does not run at build time, so an assistant or MCP tool the extension and the project both define fails when the bundle is served, naming both.
- An error names an extension by its folder.

### The manifest

`protobase.bundle.json` is the contract between a bundle and the host that serves it:

```json
{
  "version": 3,
  "protobase": "0.12.0",
  "server": "protobase.config.js",
  "public": "public",
  "spa": "index.html",
  "api": ["/api", "/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource", "/.well-known/openid-configuration"],
  "theme": "protobase.theme.css",
  "shell": { "protobase": "0.12.0", "paths": ["/index.html", "/assets", "/protobase.sw.js"] },
  "native": { "@capacitor/core": "8.5.3", "@capacitor/ios": "8.5.3" },
  "mobile": { "appId": "com.example.shop", "plugins": { "@capacitor/camera": "^8.0.1" }, "push": true },
  "nodeModules": "node_modules",
  "migrations": "migrations",
  "realtime": {
    "client_events": { "channels": { "conversations": { "events": { "typing": { "schema": { "type": "object" }, "max_bytes": 256, "per_second": 2, "burst": 4 } } } } },
    "presence": { "path": "/api/relay/presence", "grace_seconds": 30 }
  },
  "changes": {
    "resources": {
      "orders": { "table": { "schema": null, "name": "orders" }, "key": ["id"], "tenant": "organization_id", "personal": ["owner_id"] }
    }
  },
  "access": "3f9a0c6e5d1b4a7f8e2c9d0b1a3e5f7c9d2b4a6e8f0c1d3b5a7e9f2c4d6b8a0e",
  "frames": { "SpendMap": { "file": "frames/SpendMap.3b8f0c2a9d1e.html", "sha256": "3b8f0c2a9d1e…" } }
}
```

- `protobase` is the Protobase version of the copies the build used: the building CLI's own in a bundled project, and in a locked one the `@protobase` packages its lockfile installed, whichever CLI built the bundle. A host serves the bundle on the runtime of that version (see [Versioning](/reference/versioning/#bundles-and-runtimes)). A bundled project needs nothing installed; a locked one fails without its `@protobase` packages installed.
- `server`, `public`, `nodeModules` and `migrations` are relative to the bundle folder; `spa` and `theme` to `public`.
- `shell` is the admin app `public/` holds a copy of: its Protobase version and its files as URL paths. A host with a shell of its own may serve that one instead, for the paths its own `protobase.shell.json` names, never those listed here (see [The UI](#the-ui)), so the app gets that release's fixes without a rebuild.
- `native` is the native code, name to version, that `shell` runs on in the [mobile app](/guides/mobile-app/): the native packages `@protobase/mobile` pins, and `@protobase/mobile` itself at its native contract, such as `native-1`, which Protobase raises when its own native code changes. The fingerprint of the bundle's [mobile release](#mobile-releases) names them.
- `mobile` is present only when the project's config has a `mobile` section, so a host learns that the app has a mobile build without running the config: the section's `appId`, which the statement of a signed mobile release binds, its `plugins`, name to the spec it gives, `{}` when it gives none, and `push`, whether the config has [`notifications()`](/reference/notifications/), with which the binaries compile native push in; the fingerprint of the mobile release names both besides `native`. A bundle built before it names no `appId`, and one built before `push` none, which counts as `false`. The build checks the section as `protobase ios` and `protobase android` do.
- `theme` is the project's [theme](/reference/theme/), which the app links at `/protobase.theme.css`. It is always there, empty when the project has none.
- `nodeModules` is present only when the config module imports [native packages](#native-packages). It is always the `node_modules` folder beside `server`, where Bun and Node resolve the module's imports from, and holds plain packages: JavaScript, `package.json` files and native binaries for linux x64 and arm64 (glibc), which the runtime loads with `dlopen`. A host keeps it next to the server module and must not mount it `noexec` (an add-on there then fails with `failed to map segment from shared object`). Its binaries link nothing but glibc, `libstdc++.so.6`, `libgcc_s.so.1` and libraries in the bundle itself, so the run image must have those three. Without `nodeModules`, the server module is the only file the runtime reads.
- `migrations` is present only when the project has a `db/migrations` folder: its `.sql` files, which the runtime's `migrate` applies (see [Deploy](/guides/deploy/)). A host never serves it.
- `realtime` is present only when the config has [`realtime.relay`](/reference/realtime-relay/), or the app has a live resource, with sign-in or for its [visitors](/reference/realtime-relay/#apps-without-sign-in), which [the platform's switch](/reference/realtime-relay/#from-the-platform) can move to the relay: the app's part of its entry in the apps file of Protobase Realtime, the WebSocket relay, as [`relay app`](#relay-app) prints it, without the address, id or any key: `client_events`, when a channel resource has events, `open_channels`, which opens the channels of [supabase-js topics](/reference/realtime-relay/#supabase-js-topics), and with presence `presence`, the path of the app's presence endpoint and the reports' `grace_seconds`. A host that runs Realtime completes it with the app's id, keys, origin and presence key, and the presence endpoint at the app's address.
- `changes` is the change model a reader of the database's write-ahead log maps rows by (see [What the write-ahead log carries](/reference/events/#what-the-write-ahead-log-carries)): the resources configured at build time, including those from `--extend` and enabled webhook and workflow modules, by name, with its `table`, whose `schema` is `null` when the search path decides, and as column names its `key` in order, its `tenant` column or `null`, and in `personal` the column of its [owner](/reference/data-config/), `[]` without one. Use the same resource settings at build and serve time so the manifest describes the app the server loads. A bundle built before it names none. <gap>The change model cannot name resources added only during server startup, such as the record comments resource, because the manifest is written at build time.</gap>
- `access` is the SHA-256 of the config module, which holds every access rule: the runtime's `migrate` ends the live tokens given under the config before when it differs from the one the database holds (see [When the access rules change](/reference/live/#when-the-access-rules-change)). A bundle built before it names none, and its `migrate` ends them every time.
- `frames` is present only when the config draws [frame elements](/reference/frames/): each one's page under `public/frames/`, named by its hash, and its SHA-256, which `/api/meta` names and the app checks the page by before it draws it.
- `api` lists the path prefixes the server answers. A path is under a prefix when it equals it or continues it with `/` (`/api` covers `/api/meta` and `/api/v1:batchWrite`, not `/apiary`). It is always `/api` and the two OAuth discovery documents [MCP clients](/reference/auth/#oauth-for-mcp-clients) read, which answer 404 without MCP: a bundle assumes the API lives under `/api`, with the resources at the default `apiPath` `/api/v1`, `/api/meta`, the docs, the API functions and the built-in assistant beside them and Better Auth at `/api/auth`. A bundle built before them sends them to the UI: rebuild it. The serve runtime refuses a config that sets another `apiPath`.
- Every other path is the UI's. A `GET` or `HEAD` for a file in `public` gets that file; a folder gets its `index.html`. Otherwise a request whose `Accept` header contains `text/html` (a navigation) gets `spa` with status 200, so deep links such as `/orders/42` load the app; anything else gets 404. Other methods get 405.
- Files under `public/assets/` are named by their content hash and never change: serve them with `Cache-Control: public, max-age=31536000, immutable`, and everything else, `index.html` and the theme among them, with `no-cache`.
- `version` is the format of the manifest, not a Protobase version. A host that does not know it must refuse the bundle. Version 3 replaced version 2 when the admin app became a prebuilt shell, the same for every project, and gained `theme` and `shell` (and a `plugins` list, which bundles no longer carry and the runtime ignores); version 2 replaced version 1 when the config module started to import [every module the runtime supplies](#the-config-module), and gained `nodeModules`. `protobase serve` refuses an older bundle; rebuild it with `protobase build`.

### The UI

The shell, `index.html`, `assets/` and `protobase.sw.js` in `public/`, is the admin app: a production build of `@protobase/ui`'s `src/app` with no project code in it, the same for every project on a release. `@protobase/ui`'s package ships it prebuilt in `dist/shell/` and the [protobase image](/guides/deploy/#images) at `/opt/protobase/shell/`; the build copies it. It calls the API on its own origin under `/api`, so the same bundle works under any hostname, and reads everything else at runtime: the resources, views, pages, trees and roles from `/api/meta`, sign-in from `/api/auth`, its look from `/protobase.theme.css`, which it links after its own stylesheets, its tab icon from `/protobase.favicon.svg`, and its [web app manifest](/reference/installable-app/) from `/api/manifest.webmanifest`. An app ships no client code of its own: what it draws beyond the built-in screens is declared in its config (see [App pieces](/reference/custom-components/)).

### The config module

`protobase.config.js` is one ES module: the project's config as written, `protobase.config.ts` or `protobase.config.json`, the extensions' configs, and the code their paths find (`config/`, `functions/`, `jobs/`, `hooks/`, `auth/` and the other files of [Where the code is](/reference/config/#where-the-code-is)), each imported only when the app first needs it. A package the config names, such as a workflow plugin's, is imported the same way.

- Vite bundles the config into plain ES modules in UTF-8, which Node and Bun both load as they are.
- With `--bun`, Vite writes to a scratch folder and `bun build --target bun` writes the final module. Bun's output starts with `// @bun`, which tells Bun the file is already plain JavaScript: Bun neither transpiles it nor writes its transpiler cache. Bun reads such a file as Latin-1, so only Bun's own output can carry that line: its bundler writes non-ASCII text as escapes (`€` as `\u20AC`). Raw UTF-8 with that line would load as `â¬`.
- The `@protobase` packages and every package in their `dependencies` belong to the serve runtime: their imports stay `import` statements and the runtime supplies them, so the bundle carries no copy and shares the runtime's. It supplies these modules:

  | Modules | |
  | --- | --- |
  | `@protobase/config`, `@protobase/schema`, `@protobase/layout`, `@protobase/layout/jsx-runtime`, `@protobase/query`, `@protobase/server` | the server entry points of the `@protobase` packages, and what [layout files](/reference/layouts/) compile to |
  | `@protobase/schema/internal` | helpers the `@protobase` packages share, for one [loaded from disk](#packages-loaded-from-disk) such as `@protobase/documents`; not a documented API |
  | `kysely`, `kysely/helpers/postgres`, `pg`, `postgres` | the database |
  | `better-auth`, `hono`, `jose`, `zod`, `aip-parsers`, `@hono/node-server`, `@scalar/hono-api-reference` | the main entry of each other dependency the `@protobase` packages run on the server |
  | `hono/cors`, `hono/http-exception`, `hono/validator` | Hono middleware for [API functions](/guides/api-functions/) |
  | `@modelcontextprotocol/server` | the MCP server SDK shared with [the app's own tools](/reference/mcp/#the-apps-own-tools) |
  | `react`, `react/jsx-runtime`, `react-email`, `@react-email/render` | what [email templates](/reference/email/#in-a-bundle) are built from and render with, so a template, its components and the renderer share one React; `react-email` loads when the bundle first imports it |
  | `sharp` | image processing, [installed where the bundle is served](#sharp) rather than part of the runtime's file |
  | `@protobase/server/function-app` | `functionApp` |
  | `@protobase/server/tcp-bridge` | `tcpBridge` |
  | `@protobase/server/template` | `defineTemplate` |
  | `@protobase/server/notifications` | `pushMessage` |
  | `@protobase/server/tools` | the built-in assistant tools |
  | `@protobase/server/storage` | `storageProvider` |
  | `@protobase/server/email` | the [look of Protobase's own mail](/reference/email/#the-look-of-protobases-own-mail), loaded when the bundle first imports it rather than when the runtime starts |

  Importing any other `@protobase` package the runtime is built from or dependency of one (`@protobase/ui`, `react-dom`, `better-auth/plugins`, `zod/v4`, ...) fails the build with this list, also from inside an inlined package, when the finished bundle still imports it: an inlined package may re-export a module that imports one, as long as the project leaves that export unused. The runtime supplies them at its own versions, whichever the project installed. The list is `packages/cli/src/serve/host-module-ids.ts`, and each release of `@protobase/cli` publishes it as `@protobase/cli/host-modules.json`, a JSON array of the module names, so a host reads the list of the version that serves a bundle without running it; the set of packages comes from the `package.json` of `@protobase/cli` and of every `@protobase` package it depends on.
- Packages with a native add-on stay imports too, and the bundle carries them in `node_modules/` (see [Native packages](#native-packages)), as it carries a package that asks to be loaded from disk (see [Packages loaded from disk](#packages-loaded-from-disk)). Node's built-in modules stay imports.
- Everything else (the project's files and its other packages) is inlined. Nothing is minified.
- Layout files (`@jsxImportSource @protobase/layout`) compile to calls of `@protobase/layout/jsx-runtime`, for production whatever `NODE_ENV` says. The build refuses one with a function, class, `new` value or hook in its JSX, naming the file, line and column ([what a layout may hold](/reference/layouts/#what-a-layout-may-hold)).
- It exports the configs as they are, not called: `own` (the project's), `extensions` and `packages`. The serve runtime reads the configs again, a config function called with `command: 'serve'` and the host's environment, merges them as `protobase dev` does and builds the app from them.

The serve runtime reads the environment when it imports the module, on the host.

### Native packages

A package with a native add-on cannot be inlined: it loads a compiled `.node` file from its own folder at runtime. The build recognises one by a `.node` file or a `binding.gyp` in it, or by optional dependencies that carry the add-on per platform and name a linux one (`@node-rs/argon2-linux-x64-gnu`). For each such package the config module imports, directly or through an inlined package:

- The import stays an import, which resolves at runtime to `node_modules/<package>` beside the config module.
- The package and everything it needs at runtime (its dependencies and the optional ones that are installed, recursively) are copied to `node_modules/` as one tree: each package at the top, a second version of one under the package that needs it. Files of a package are copied as they are, except native binaries.
- Every native binary in them (ELF, Mach-O or PE, told by its headers, not its name) is copied only when it is for linux x64 or linux arm64 with glibc: the run image is Bun's distroless image (Debian) for amd64 and arm64, and a bundle may run on either. Binaries for macOS, Windows, musl or other architectures stay behind, as do platform packages for them (by their `os`, `cpu` and `libc` fields).
- Every add-on needs a `.node` binary for both, in its package or in its platform packages. Otherwise the build fails and names each package, the platforms it misses and the ones it has. It never ships a binary built for the wrong platform.
- Every binary it copies may link only glibc's libraries, the C++ runtime (`libstdc++.so.6`, `libgcc_s.so.1`) and libraries the bundle carries itself; otherwise the build fails and names the binary and the library. Every add-on in common use links `libgcc_s` and, when written in C++, `libstdc++`. Bun's distroless image has glibc only, so the run image adds those two (Debian's `libgcc-s1` and `libstdc++6`); without them an add-on fails to load (`libstdc++.so.6: cannot open shared object file`).

What that means for a package:

- **Prebuilt binaries for every platform inside the npm package** (prebuildify and node-gyp-build: `argon2`, `bcrypt` 6, `bufferutil`): builds anywhere, macOS included.
- **Per-platform optional packages** (napi-rs, such as `@node-rs/argon2`): a package manager installs only the build machine's, so the build fails until the linux ones are installed as well. With Bun, `bun install --os='*' --cpu='*'` installs every platform's. With pnpm, in `pnpm-workspace.yaml`:

  ```yaml
  supportedArchitectures:
    os: [current, linux]
    cpu: [current, x64, arm64]
    libc: [current, glibc]
  ```

- **Built or downloaded on install** (node-gyp from source, prebuild-install such as `better-sqlite3`, node-pre-gyp): only the build machine's binary exists, so the build fails, on a linux machine too, which has one architecture.

The bundle then runs on linux only: `protobase serve` of it on macOS cannot load the add-ons. Check it in a linux container of a run image with the C++ runtime, built from this `Dockerfile` (`docker build -t protobase-run .`, with `--platform linux/amd64` for the other architecture):

```dockerfile
FROM debian:trixie-slim AS libs
RUN d=/usr/lib/$(uname -m)-linux-gnu && mkdir -p /out$d && cp -a $d/libstdc++.so.6* $d/libgcc_s.so.1 /out$d/
# Only for an app with image variants or placeholders, or that imports sharp
FROM oven/bun:1.4.4 AS sharp
WORKDIR /sharp
RUN bun add sharp
FROM oven/bun:1.4.4-distroless
COPY --from=libs /out/ /
COPY --from=sharp /sharp/node_modules /node_modules
```

```sh
docker run --rm -p 127.0.0.1:8787:8787 -e DATABASE_URL -e PROTOBASE_URL -e PROTOBASE_SECRET \
  -v "$PWD/dist:/app:ro" -v "$PWD/protobase-serve.js:/opt/protobase/protobase-serve.js:ro" \
  protobase-run --no-install /opt/protobase/protobase-serve.js /app/protobase.config.js
```

### sharp

[sharp](https://sharp.pixelplumbing.com) is the one native package a bundle does not carry: its import stays, and it loads from where the bundle is served. Both [Protobase images](/guides/deploy/#images) have it in `/node_modules`, where the lookup from every folder ends, so an app that imports it gets the image's copy and lists no sharp of its own. On any other host, install it beside the bundle or in a folder above it (`bun add sharp`).

### Packages loaded from disk

A package whose `package.json` says `"protobase": { "inline": false }` is never inlined: it stays an import, and the bundle carries it and what it needs in `node_modules/`, as it carries a [native package](#native-packages). A package does this when it reads files of its own or of its dependencies at runtime, which an inlined copy no longer has beside it, as `@protobase/documents` does through React PDF's fonts and Unicode data. Packages the runtime supplies stay the runtime's: the bundle does not carry a copy of them.

## `types`

```sh
protobase types   # writes .protobase/tsconfig.json and register.d.ts; dev, build and every command that loads the config write them too
```

Writes `.protobase/tsconfig.json`, which the project's `tsconfig.json` extends (`"extends": "./.protobase/tsconfig.json"`). In a bundled project its `paths` point each `@protobase` package and each package the serve runtime supplies, by name and by each of its exports (`@protobase/layout/jsx-runtime`, `kysely`, `zod`, ...), at the declarations of the CLI that builds the app, so the editor and `tsc` see the version that runs with nothing installed. There is no catch-all, so a package the project imports and lacks still fails as missing. React carries no types of its own, so the project keeps `@types/react`, as it keeps `@types/node`. A locked project's installed packages type themselves, so its file holds no `paths`. A `paths` of the project's own `tsconfig.json` replaces the generated one, as `extends` does with any option.

With a `config/index.ts` or a `locales/` folder, it also writes `.protobase/register.d.ts`, which registers that module's type and the keys of each [namespace](/reference/languages/#namespaces) of `locales/` with `@protobase/layout`, so [typed layouts](/reference/layouts/#typed-layouts) and `<Trans>` check the app's resource names, fields and text keys, and the generated `tsconfig.json` includes it beside the project's own files (`"include": ["../**/*", "register.d.ts"]`). A project `tsconfig.json` with an `include` of its own replaces that one, so it lists `.protobase/register.d.ts` there too. With `locales/`, the generated `tsconfig.json` sets `resolveJsonModule`, since a namespace's keys are its JSON file's.

`.protobase/` ignores itself in git: the paths are this machine's. Write the file again after installing another CLI; `dev` and `build` do it on every run.

A new app type-checks with TypeScript 7, whose `tsc` its `typecheck` script runs; the generated file works with TypeScript 6 too, so an app made earlier can keep it. TypeScript 7 ships no `tsserver.js`, so an editor told to use the workspace's TypeScript version needs its TypeScript 7 language support.

### Types from one package

An app built by a CLI installed elsewhere, such as globally or in an image, needs no `@protobase` package but `@protobase/types`, and its `tsconfig.json` extends that package's in place of `.protobase/tsconfig.json`:

```json
{ "extends": "@protobase/types/tsconfig.json" }
```

One command moves an app onto it, whichever Protobase version the app lists:

```sh
bunx @protobase/cli@latest types --setup
```

- **`package.json`:** it removes the `@protobase` packages other than `@protobase/types`, the packages the serve runtime supplies (`react`, `react-email`, `sharp`, `better-auth`, `jose`, `kysely`, `pg`, `postgres`, `zod`, `hono`, ...) and their `@types`, with `@types/node`, and adds `@protobase/types` to `devDependencies` at the caret range of the CLI that runs. It removes `sharp` too, which only the [Protobase images](/guides/deploy/#images) install, and says so: to run an app that uses it elsewhere, install sharp in a folder above it or put it back with `bun add sharp`. A supplied package stays when the app's code imports a part of it `@protobase/types` has no types for, such as `better-auth/crypto`.
- **`tsconfig.json`:** it becomes the line above. One that sets anything the package's does not keeps all of its options, and only its `extends` changes.
- **`bun.lock`:** it runs `bun install`. Without a `bun.lock`, install with the app's own package manager.

It prints each change and what it kept, and does not read the config. Run again, it changes nothing. The app's scripts that call `protobase` then need the CLI installed elsewhere, such as with `bun add --global @protobase/cli`, and a script that imports a removed package runs through [`protobase run`](#run). The CLI carries neither `@protobase/modules` nor `@protobase/documents`, so an app that uses one builds where it is installed in a folder above the app, as the [`protobase-dev` image](/guides/deploy/#images) has them in `/workspace`.

It holds the declarations of what a config imports from the `@protobase` packages, the official modules included, with Better Auth's for the sign-in `loadProjectAuth` answers, such as its `auth.api`, and of `hono`, `jose`, `kysely`, `pg`, `postgres`, `react`, `react-email`, `sharp`, `zod` and Node, in under 10 MB and with no code that runs. TypeScript is not in it. The editor has types in a fresh clone, before any command ran, and `protobase types` adds the app's own resource names and text keys. An app keeps working with a newer CLI than its `@protobase/types`; updating the package adds the newer types. An app still installs any other package it imports, such as `vitest`, or `better-auth` for `better-auth/crypto`.

The compiler options can be overridden, but `paths` of the project's own replace the package's, and its types with them, so name the project's folders in the [`imports`](https://nodejs.org/api/packages.html#subpath-imports) of `package.json` instead. An `include` or `exclude` of the project's own replaces the package's, so an `include` lists `.protobase/register.d.ts` too.

<gap>An app cannot import `@protobase/client`, `@protobase/ui` or `@protobase/ui/frame` with this package alone because their types in it are not implemented.</gap>

<gap>Tests that load the config cannot run with this package alone because a test command that uses the CLI's packages is not implemented.</gap>

## `run`

```sh
protobase run <file> [args...]   # e.g. "db:seed": "protobase run seed/cli.ts"
```

Runs one of the project's scripts, such as a seed or a migration, under Bun in a process of its own, in the current directory, with the arguments after the file, options included, passed to the script and its exit code passed back. In a bundled project the script's imports of the `@protobase` packages and of every package the serve runtime supplies (`kysely`, `pg`, `postgres`, `zod`, ...) get the CLI's own copies, as a bundle gets the runtime's, with nothing installed: a preload registers them as Bun's virtual modules. A locked project's script imports its installed packages. Bun never installs a missing package for it (`--no-install`), so a script that imports a package the project lacks fails as missing. It needs `bun` on `PATH`.

## `build-serve`

```sh
protobase build-serve [--out dist/protobase-serve.js] [--bun]   # or, in this repository: bun run build:serve
```

Bundles the serve runtime (`@protobase/cli`'s `src/serve/main.ts`) and all its dependencies into one file, about 3 MB. A host needs Bun and this file, nothing else. `--bun` has Bun's bundler write the file, as for [`build`](#build), and needs `bun` on `PATH`; the `protobase` image is built from such a file. The file carries the Protobase version it was built from, which decides [the bundles it serves](/reference/versioning/#bundles-and-runtimes).

```sh
bun --no-install protobase-serve.js [serve] <bundle>                 # the folder: the app and the API; the config module: the API
bun --no-install protobase-serve.js migrate <bundle>                 # apply the bundle's migrations and the framework's steps its snapshot records to DATABASE_URL
bun --no-install protobase-serve.js migrate-release <bundle>         # [--plan] apply this release's own schema steps to DATABASE_URL
bun --no-install protobase-serve.js call <bundle> users.create       # JSON on stdin and stdout
bun --no-install protobase-serve.js create-admin <bundle> <email>    # [--name <name>] [--generate-password | --password-stdin]
bun --no-install protobase-serve.js token <bundle> <email>           # [--ttl 15m] [--organization <slug|id>] [--verified-only]
```

`migrate` loads the bundle's config for the names of the framework's steps, which imports the resources' modules and `auth/hooks.ts`, and needs `DATABASE_URL`, whatever those modules need as they load, and the environment that turns on the modules the snapshot records, such as `PROTOBASE_ASSISTANT_API_KEY` for the built-in assistant; `create-admin` loads the app with its settings and refuses an auth schema that is behind; without `--generate-password` or `--password-stdin` it asks for the password at a hidden prompt. Given the folder, the runtime serves the bundle's own copy of the app. See [`token`](#token) for issuing a bearer token from the bundle and [Deploy](/guides/deploy/#a-self-hosted-image) for running these commands in a self-hosted image.

`migrate` validates the config before applying SQL or rotating live access, even when the bundle has no SQL migrations. A config error aborts the deploy, so the running app continues under its existing rules and its tokens stay valid until they expire or a successful migration rotates access.

### Call a bundle operation

A program can run `protobase-serve call <bundle> <operation>` [inside the running container](/guides/deploy/#add-a-user). Send one JSON object on stdin and close the stream. Read one line of JSON on stdout, including on failure. App logs and diagnostics for `operation_failed` go to stderr. Only registered operations run. The runtime starts no listener or jobs and writes no files.

`users.create` loads the bundle's sign-in settings and hooks, checks the auth migration record and creates an account as [`users create`](#users) does. It takes no organization argument. The first user becomes an administrator even if you supply another role. Later users take the app's default role unless you supply `role`.

```sh
printf '%s\n' '{"email":"reader@example.com","name":"Reader","role":"reader"}' |
  bun --no-install protobase-serve.js call dist users.create
```

Only `email` is required. Omit `password` and `generatePassword` for a passwordless account. To set a password, send `password` (12 to 128 characters) through stdin from your program, or set `generatePassword` to `true` to receive one in the answer. Keep that answer out of logs.

- A new account returns `{"created":true,"id":"42","role":"reader"}` with its stored key and role, plus `password` only when generated.
- An existing address returns `{"created":false}` and leaves the account unchanged. Both outcomes exit with status 0.
- Errors exit with status 1 and return `error` and `code`. Branch on `code`. Both `role_required` and `unknown_role` include a `roles` array of choices. The other codes are `unknown_operation`, `invalid_input` and `operation_failed`.

TypeScript callers can import the types without loading the server.

```ts
import type { UsersCreateInput, UsersCreateAnswer } from '@protobase/cli/operations'
```

### Release steps

A bundle built on one release can be served on the runtime of a newer one, whose built-in schemas may have moved on: new steps of the [sign-in tables](/reference/auth/#migrations), a newer jobs or workflows schema. `migrate-release` brings the database to them straight from the bundle, with no checkout of the project, and writes no file into it:

```sh
bun --no-install protobase-serve.js migrate <bundle>                  # on the runtime of the bundle's own release, first
bun --no-install protobase-serve.js migrate-release <bundle> --plan   # print what this release still needs, as SQL
bun --no-install protobase-serve.js migrate-release <bundle>          # apply it
```

When the bundle contains migrations, `migrate <bundle>` requires the runtime of the bundle's release. The framework's steps in `protobase.snapshot.json` belong to that release. Before running any migrations for an upgrade, check the app config with the newer release's `protobase doctor --without-database` or `protobase build`. Apply the migrations with `migrate <bundle>` on the bundle's runtime, then run `migrate-release <bundle>` on the newer runtime before serving the app there. The server refuses to start on a database that lacks a step of its release.

It loads the bundle's config with the app's settings, as `create-admin` does, and compares every feature the config turns on with the database itself, as [`migration`](#migration) does with `DATABASE_URL` set: the sign-in tables by the steps their `auth_steps` table records, or for a store a Protobase before 0.130 left, by the versions its `auth_migrations` table records, which it records in `auth_steps` before `auth` step 6 drops `auth_migrations`, the jobs schema by the step pg-boss's version is at and the version Protobase's functions carry, the change capture, workflows, notifications and the other built-in schemas by what the database has. It applies what differs in one transaction, then the row that records the release in `migrations.history`, with or without sign-in, keeping the decisions of its newest row, which the server reads at startup, behind the lock `migrate` takes, stopping at once while another run holds it, prints each part it applies, such as `applying auth`, or that the database is up to date, so a second run applies nothing. A step whose check refuses the rows already there, such as two From addresses one person entered with different case, stops it with the step's message and exit code 1, and nothing is applied. It refuses a database that lacks any of the bundle's own migrations, since the steps are compared with what they made.

`--plan` applies nothing and prints the same statements as one SQL script, each part under a comment, ending with `-- N steps to apply; nothing was applied`. The script records the sign-in versions it applies itself, so a host can run it in a transaction of its own, such as one it rolls back to try it first, or one it commits while nothing else writes.

It can bring the database past the project's `protobase.snapshot.json`. A project that records the same steps later with its own [`migration`](#migration) applies them without doing any twice: `migrate` goes on from the model the release's row records.

## `serve`

```sh
bun --no-install protobase-serve.js <bundle>/protobase.config.js   # production, under Bun: the API
protobase serve <bundle>/protobase.config.js                       # the same, with the CLI on Node or Bun
protobase serve <bundle>                                           # the whole bundle as a host serves it, e.g. bun run --cwd tests/apps/erp serve
```

Serves the API of a bundle from `protobase build` and owns the process around it. Given the bundle folder, `protobase serve` also serves its UI by [the manifest's rules](#the-manifest), so a bundle can be checked locally exactly as the host will serve it.

**Its own shell.** Given the bundle folder, `protobase serve` serves the root, navigations and the paths its shell's `protobase.shell.json` names from a shell of its own when it has one: the folder `PROTOBASE_SHELL` names, else the prebuilt shell of the installed `@protobase/ui` (none when the CLI runs from this repository's sources). Without one it serves the bundle's copy. Its startup output says which (`app      the app of Protobase 0.12.3 from ...`). The theme, the icons and the API always come from the bundle.

| Variable | |
| --- | --- |
| `DATABASE_URL` | the API's pool (Kysely over `pg`, 10 connections) |
| `PROTOBASE_DB_CONNECTIONS` | the connections that pool opens, such as the database's limit for the app; default 10. Sign-in's store shares them. [API functions](/guides/api-functions/) and [jobs](/reference/jobs/) hold at most one less, so a long import leaves a connection to page and API requests; those with [`longQueries`](/guides/api-functions/#long-queries) take theirs from one more connection, kept for them. A query waits at most 2 seconds for a free connection, then fails with `503 connections-busy` ([Safety](/reference/api/#safety)); a new connection may take up to 30 seconds to open, such as while a database that scaled to zero wakes |
| `PORT` | default 8787 |
| `PROTOBASE_HOST` | the IP address the server listens on, such as `127.0.0.1` so only this computer reaches it; default every interface |
| `REQUEST_LOG` | `true` logs every request; default `false` |
| `PROTOBASE_SMTP_URL` | the SMTP server for password-reset mail, emailed sign-in and two-factor codes and the app's own [email](/reference/email/), credential included: `smtp://user:password@host:587` (STARTTLS required, `?requireTLS=false` sends in plaintext, see [Email](/reference/email/#configuration)) or `smtps://...:465`; without it they are off ([Password reset](/reference/auth/#password-reset), [Emailed sign-in codes](/reference/auth/#emailed-sign-in-codes)) |
| `PROTOBASE_MAIL_FROM` | the sender of that mail, a plain address such as `noreply@admin.example.com`; set with `PROTOBASE_SMTP_URL` or not at all |
| `PROTOBASE_APP_NAME` | the app's name, such as `Property Finder`: what its auth emails, its sidebar, its browser tabs and the [installed app](/reference/installable-app/) call it, and the sender's display name of its mail, over the config's [`name`](/reference/config/app/#name) |
| `PROTOBASE_SIGN_IN_ISSUER`, `PROTOBASE_SIGN_IN_CLIENT_ID`, `PROTOBASE_SIGN_IN_CLIENT_SECRET` | an OpenID Connect provider people who have an account can sign in with; all three or none. `PROTOBASE_SIGN_IN_PROVIDER`, `PROTOBASE_SIGN_IN_NAME`, `PROTOBASE_SIGN_IN_AUTHORIZATION_PARAMS`, `PROTOBASE_SIGN_IN_HIDDEN`, `PROTOBASE_SIGN_IN_BUTTON`, `PROTOBASE_SIGN_IN_DEVICES` and `PROTOBASE_SIGN_IN_MCP` are optional, `PROTOBASE_SIGN_IN_TOKENS=true` turns on [token sign-in](/reference/auth/#token-sign-in), and `PROTOBASE_SIGN_IN_<ID>_ISSUER` and so on add more providers, each named by its id ([Platform sign-in providers](/reference/auth/#platform-sign-in-providers)) |
| `PROTOBASE_OPERATOR_ISSUER`, `PROTOBASE_OPERATOR_CLIENT_ID`, `PROTOBASE_OPERATOR_CLIENT_SECRET` | the OpenID Connect provider of the operator's staff, for [staff sign-in](/reference/auth/#staff-sign-in) as people of the app; all three or none. `PROTOBASE_OPERATOR_NAME` and `PROTOBASE_OPERATOR_GROUP` are optional ([Operator provider](/reference/auth/#operator-provider)) |
| `PROTOBASE_ORIGINS`, `PROTOBASE_PASSKEY_DOMAIN` | the other origins the app is served on, comma separated, and the host new passkeys are made for ([Several origins](/reference/auth/#several-origins)) |
| `PROTOBASE_CORS_ORIGINS` | other websites whose browser code may call the API, `*` or comma separated http and https origins ([CORS](/reference/api/#cors)) |
| `PROTOBASE_SECRET` | the app's secret, unless the config sets [`secret`](/reference/config/app/#secret): must be at least 32 bytes and not the `.env.example` placeholder (`openssl rand -base64 32`), or `serve` refuses to start |
| `PROTOBASE_PREVIOUS_SECRETS` | the app's secrets before `PROTOBASE_SECRET`, newest first, comma separated, which still decrypt what they encrypted, unless the config sets [`previousSecrets`](/reference/config/app/#previoussecrets) |
| `PROTOBASE_TRUSTED_ORIGINS` | extra origins that may call the auth endpoints, comma separated, unless the config sets [`auth.trustedOrigins`](/reference/config/sign-in/#authtrustedorigins) |
| `PROTOBASE_PUBLISHABLE_KEY`, `PROTOBASE_SECRET_KEY` | the app's [API keys](/reference/config/api/#apikeys), unless the config sets `apiKeys` |
| `PROTOBASE_FORMS_SECRET` | the secret [public forms](/reference/forms/#bot-check) sign their bot checks with, over the app's secret |
| `PROTOBASE_VAPID_PUBLIC_KEY`, `PROTOBASE_VAPID_PRIVATE_KEY`, `PROTOBASE_VAPID_SUBJECT` | the key pair and contact of [Web Push](/reference/notifications/#web-push), from [`notifications vapid-keys`](#notifications-vapid-keys) |
| `PROTOBASE_ASSISTANT_URL`, `PROTOBASE_ASSISTANT_API_KEY`, `PROTOBASE_ASSISTANT_MODEL`, `PROTOBASE_ASSISTANT_BASE_URL` | the [assistant](/reference/assistant/#which-backend): a backend elsewhere, or the built-in one on OpenRouter or another OpenAI-compatible endpoint; without them there is none |
| `PROTOBASE_FIRST_ADMIN_URL` | the hosting platform's page where the app's first user is added, such as its console's; while the app has no users, the sign-in page links there in place of the `protobase users create` command ([the first admin](/reference/auth/#first-run)) |
| `PROTOBASE_RUNS_ON_NOTE` | `true` ends the sign-in page on the [Runs on Protobase note](/reference/app-identity/#runs-on-protobase-note), for a hosting platform; default `false`, and any value but `true` or `false` stops startup |
| `PROTOBASE_RUNTIME_URL` | the endpoint behind the top bar's [runtime update button](/reference/versioning/#runtime-updates), such as a hosting platform's; without it there is no button |
| `PROTOBASE_SENTRY_DSN` | the DSN of a Sentry-compatible error tracker the app's server and admin app send their errors to, after the config's `errorReporting` ([Error reporting](/reference/api/#error-reporting)); without it nothing is sent |
| `PROTOBASE_FRAMEWORK_SENTRY_DSN` | the DSN that takes the server's errors that are not the app's, such as a hosting platform's own, while the app's DSN keeps the app's ([Whose an error is](/reference/api/#whose-an-error-is)); without it the app's DSN takes every error |
| `PROTOBASE_BROWSER_SENTRY_DSN` | the DSN the admin app sends its errors to in place of `PROTOBASE_SENTRY_DSN`'s, after the config's `errorReporting.browser.dsn` ([Error reporting](/reference/api/#error-reporting)) |
| `PROTOBASE_SENTRY_RELEASE` | the version deployed, such as its commit, which every error the app and the framework report names, after the config's `errorReporting.release` ([Error reporting](/reference/api/#error-reporting)) |
| `PROTOBASE_SENTRY_FRAMEWORK_ERRORS` | `true` sends the errors that are not the app's to the app's DSN as well while `PROTOBASE_FRAMEWORK_SENTRY_DSN` takes them; default `false`, and any value but `true` or `false` stops startup |
| `PROTOBASE_REALTIME_RELAY_URL`, `PROTOBASE_REALTIME_RELAY_SOCKET_URL`, `PROTOBASE_REALTIME_RELAY_APP`, `PROTOBASE_REALTIME_RELAY_API_KEY`, `PROTOBASE_REALTIME_RELAY_TICKET_KEY`, `PROTOBASE_REALTIME_RELAY_PRESENCE_KEY` | the address the app's server sends commands to, the socket pages connect at (default `/api/realtime/socket`), the app's id, its API and ticket keys and its presence key of [Protobase Realtime](/reference/realtime-relay/#from-the-platform), the WebSocket relay, each where the config's `realtime.relay` leaves it out; without `realtime.relay` or `PROTOBASE_REALTIME_RELAY_ENABLED` the relay stays off |
| `PROTOBASE_REALTIME_RELAY_ENABLED` | `true` when the platform moves the app to [Realtime](/reference/realtime-relay/#from-the-platform), with the channels of `realtime.relay` or else of its live resources whose conversation page has `members`, none without one, and for an app without sign-in, its visitors; for an app without `realtime.relay` and without a live resource, `true` leaves the relay off and the server says why as it starts. Unset or empty is `false`; any other value stops the server |
| `PROTOBASE_REALTIME_BINARY`, `PROTOBASE_REALTIME_DOWNLOAD_URL` | `protobase dev` only: the path of a [Realtime](/reference/realtime-relay/#local-development) build of your own to run, unchecked, in place of the pinned release it downloads, and the address it downloads that release from, default the Protobase Realtime releases |
| `PROTOBASE_CHANGES_BINARY`, `PROTOBASE_CHANGES_DOWNLOAD_URL` | `protobase dev` only: the same for [protobase-changes](/reference/realtime-relay/#local-development), the relay's changes service, default the protobase-changes releases |
| `PROTOBASE_MAP_STYLE_URL` | the URL of the MapLibre style the record page's [maps](/reference/ui-config/#maps) are drawn with, after the config's `maps`; without it there are no maps |
| `PROTOBASE_SOURCES` | other Protobase APIs whose resources the app draws as its own, a JSON list of `{ "url", "label", "resources", "roles"? }` after the config's `remoteResources` ([Remote resources](/reference/remote-resources/#declaring-a-source)) |
| `PROTOBASE_FILES_<NAME>`, `PROTOBASE_FILES_RETENTION`, `PROTOBASE_FILES_SECRET` | [file providers](/reference/files/#providers) and their settings, over `files` in the config; a bucket's credentials in `PROTOBASE_FILES_<NAME>_ACCESS_KEY_ID` and `_SECRET_ACCESS_KEY` |
| `PROTOBASE_FILES_CLEANUP_MINUTES` | minutes between runs of the [scheduled file deletes](/reference/files/#deleting-files), default 60; 0 leaves them to `protobase files cleanup` or the platform |
| `PROTOBASE_ENCRYPTION_KEY`, `PROTOBASE_ENCRYPTION_PREVIOUS_KEYS` | the key [encrypted fields](/reference/data-config/#encrypted-fields) are sealed with, 32 random bytes in base64 (`openssl rand -base64 32`), and the comma separated keys they were sealed with before, which still open them |
| `PROTOBASE_JOBS` | `false` runs none of the app's [jobs](/reference/jobs/) in this process, which still enqueues them; default `true` |
| `PROTOBASE_STARTUP_CHECKS` | `false` skips the startup reads of the auth, changes, computed columns, webhooks and jobs schemas, which make a start slower; default `true`. Set it only to restart a bundle that already started on this database, such as when a platform wakes a sleeping app, never for a new bundle or after its migrations ran |
| `PROTOBASE_SHELL` | `protobase serve <bundle>` only: a shell folder, such as the `/opt/protobase/shell` of a protobase image or `@protobase/ui`'s `dist/shell`, to serve the bundle's app from (see [its own shell](#serve)) |
| `PROTOBASE_TRUSTED_PROXIES` | the proxies in front of the server, addresses or CIDR ranges, comma separated: a request from one of them names its client in `X-Forwarded-For`; without it the client is the connection's address ([Client addresses](/reference/auth/#client-addresses)) |
| `PROTOBASE_SERVER_PLUGINS` | the [server plugins](/reference/config/api/#serverplugins) a host runs in every app, package names or absolute module paths, comma separated, after the config's `serverPlugins` |
| `PROTOBASE_POSTHOG_KEY`, `PROTOBASE_POSTHOG_HOST` | the PostHog project the platform records [sessions](/reference/auth/#session-recording) in, together, under the app's own `analytics` |
| `PROTOBASE_CONSENT_URL`, `PROTOBASE_CONSENT_PROVIDER_URL`, `PROTOBASE_CONSENT_PROVIDER_KEY`, `PROTOBASE_CONSENT_PROVIDER_TOKEN`, `PROTOBASE_CONSENT_SIGNING_KEY` | the page where people manage their consent, the [consent provider](/reference/auth/#a-consent-provider) the app reads choices from, those three together, and the key an app that is a provider signs its answers with |
| `PROTOBASE_JOBS_DRAIN_TOKEN` | the operator's bearer token for `POST /api/jobs/drain`, which [runs the due jobs](/reference/jobs/#hosts-that-sleep) of a host that lets the app sleep; without it there is no such endpoint |

The relay's variables were named `PROTOBASE_REALTIME_URL`, `PROTOBASE_REALTIME_APP`, `PROTOBASE_REALTIME_API_KEY`, `PROTOBASE_REALTIME_TICKET_KEY`, `PROTOBASE_REALTIME_PRESENCE_KEY` and `PROTOBASE_REALTIME_ENABLED` before; the server no longer reads those names, so a deployment that sets them sets the `PROTOBASE_REALTIME_RELAY_` names above in their place, or its app runs without the relay.

The app's address and secret are `PROTOBASE_URL` and `PROTOBASE_SECRET` unless its config sets `url` and `secret` (see [App options](/reference/config/app/)); its other settings are the project's own variables, read by its config, which the runtime reads again at start with the host's environment. `protobase serve` also loads the nearest `.env`, like `dev`; the runtime takes the environment as it is.

- **Routes:** `createAdmin` (`/api/v1`, `/api/meta`, `/api/functions/*`, `/api/auth/*`, ...) and `GET /health`, which answers `{"status":"ok"}` without a token and without touching the database. The runtime never serves the UI; `protobase serve <bundle>` serves `public/` for every path outside the manifest's `api` and `/.well-known/webauthn`, after `/health` and the [configured MCP endpoints](/reference/mcp/#several-addresses), with `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'; frame-src 'none'`, so no other site frames its pages and a page loads no frame but those it writes itself.
- **Manifest:** a config module needs its `protobase.bundle.json` beside it. The runtime checks no version: the host picks the runtime from the manifest's `protobase` (see [Versioning](/reference/versioning/#bundles-and-runtimes)).
- **Startup:** a config module that `protobase build` did not write, a config with an `apiPath` other than `/api/v1`, or one with sign-in on and no secret or URL, stops startup with a one-line error, and the runtime with the [exit code](#exit-codes) of a failure the app must fix, as does a missing `DATABASE_URL`, an auth store that has not applied every migration of this version, or has a newer one (see [`migrate`](#migrate)), a resource over a table of the auth store, a resource whose [events](/reference/events/) or [history](/reference/history/) lack their triggers or have out-of-date ones, or a missing history or [comments](/reference/comments/#the-table) table, a [rollup or formula field](/reference/data-config/#rollups-and-formulas) whose column or trigger is missing or out of date, a jobs schema that is missing or behind for a config with [jobs](/reference/jobs/#the-jobs-schema) (see [`migration`](#migration)), an [AI field or action](/reference/ai/#the-model) without a model key, [encrypted fields](/reference/data-config/#encrypted-fields) without a key, or another resource over their column, while a taken port or a missing `DATABASE_URL` is the host's; `PROTOBASE_STARTUP_CHECKS=false` skips the checks of those schemas and the key. `protobase serve listening on port <port>` means it is ready.
- **Jobs:** with [jobs](/reference/jobs/) in the config it runs them beside the API, unless `PROTOBASE_JOBS=false`, and with `PROTOBASE_JOBS_DRAIN_TOKEN` it answers `POST /api/jobs/drain` for the operator.
- **Shutdown:** the first SIGTERM or SIGINT stops accepting connections, answers the requests held open waiting at once (a [runner's](/reference/workflows/#runners) claim gets no job), closes open WebSockets with 1001 (dropping any still open after 5 seconds), and waits for open requests, answering each with `Connection: close` so a client that polls on a kept-alive connection asks no more of this process; a request still open after 30 seconds has its connection dropped. It then gives running jobs 30 seconds to finish, drains the pool `serve` created and exits with 0.
- **Host modules:** under Bun, the runtime registers [the modules it supplies](#the-config-module) as virtual modules, so the bundle needs no `node_modules` for them. `protobase serve` and `protobase worker` under Bun do the same with the CLI's own copies, whatever the project installed, so a bundle runs on the copies of the CLI that runs it. <gap>`protobase serve` and `protobase worker` on Node cannot give a bundle the CLI's own host modules because a module hook for Node is not implemented.</gap> On Node both resolve them from the `node_modules` next to the bundle, so there keep the bundle inside the project, whose installed versions it then runs on. Native packages load from the bundle's own `node_modules/` under both.
- **Read-only hosts:** nothing is written: no install (`--no-install`), and for a bundle built with `--bun` no transpiling and so no transpiler cache. A bundle with `node_modules/` needs its folder mounted without `noexec`, since its add-ons are mapped as executable code.

### Exit codes

The runtime's exit code says whose a failed command is to fix, so a host can tell a failure the app's developer must fix from one of Protobase or the host itself without reading the message. It is a stable contract:

| Code | |
| --- | --- |
| `0` | the command finished, or the server stopped on SIGTERM or SIGINT |
| `78` | the app's to fix (`EX_CONFIG` of sysexits): an error thrown in the bundle's own code as it loads or starts, such as a module that throws on import, printed with its stack; or one of Protobase's checks that says what in the app's config, environment or migrations to change, such as an `auth.organizations` it does not take or a `PROTOBASE_JOBS` other than `true` or `false`, printed as its message alone |
| any other | Protobase's or the host's, such as a database it cannot reach or a write the database refused, printed with its stack |

An error is the app's when the frame that threw it, the first past the runtime's own, is in a file of the bundle's folder outside its `node_modules`, as error trackers tell an app's frames from the rest; Protobase's checks throw an `AppError` (exported by `@protobase/server`), which counts as the app's wherever it is thrown. The same rule decides which DSN [an error is reported to](/reference/api/#whose-an-error-is). A crash after the server started still exits with 1.

### Read replicas

The runtime may serve from a read replica of the app's database, such as one on another server with its own address. At start it asks Postgres once whether the database is in recovery (`pg_is_in_recovery()`); on a primary that is all it reads. On a replica it reads how its replication stands every 15 seconds while it serves, from views and functions any database role may read:

| State | |
| --- | --- |
| `streaming` | its WAL receiver streams the primary's changes, and it applied all it received, or the newest change it applied is at most 5 minutes old |
| `behind` | its WAL receiver streams, but it has changes yet to apply and the newest one it applied is more than 5 minutes old |
| `disconnected` | no WAL receiver streams: it is gone, or starting, waiting or stopping, so the replica gets no changes |

`/api/meta` names it to everyone as `replica`: `{ "replication": "streaming" }`, or `{ "replication": "disconnected", "replayedAt": "2026-08-01T12:00:00.000Z" }`, `replayedAt` being when the newest change the replica applied was made on the primary, left out before it applied any. A page of the admin app on a replica reads `/meta` every 15 seconds while it is in view, and while the replica is behind or disconnected it shows a notice below the top bar that its data may be outdated, and why, with the time of that newest change. A replica that only restores archived WAL, without streaming, counts as disconnected.

## `worker`

```sh
protobase worker <bundle>   # a bundle from `protobase build`: its folder or its protobase.config.js
```

Runs the bundle's [jobs](/reference/jobs/), and the delivery of its [events](/reference/webhooks/#delivery-and-retries), and nothing else, until SIGTERM or SIGINT, which let running jobs finish for 30 seconds as `serve` does. It checks the bundle's version and the jobs schema at start like `serve`, reads the `.env` nearest the current directory and needs `DATABASE_URL`. Run it beside a `serve` with `PROTOBASE_JOBS=false`, from the same bundle. It refuses a bundle with nothing to run: no jobs, no resource with events, history, comments or an AI field, and no [time rollup](/reference/data-config/#keeping-it-up-to-date), whose jobs are Protobase's own. Like `serve`, it reports a crash to the app's [error tracker](/reference/api/#error-reporting). `protobase worker running <n> jobs` means it is ready.

## `files cleanup`

```sh
protobase files cleanup            # the project in the current directory
protobase files cleanup <bundle>   # a bundle from `protobase build`: its folder or its protobase.config.js
```

Runs the [scheduled file deletes](/reference/files/#deleting-files) that are due: replaced and cleared files past their retention, and uploads nobody saved. A file a row references again is kept. It prints each file it deleted or kept. It reads the `.env` nearest the current directory and needs `DATABASE_URL`. `protobase serve` runs the same every hour; this is for cron, or a host that turns that off.

## `encryption status`

```sh
protobase encryption status            # the project in the current directory
protobase encryption status <bundle>   # a bundle from `protobase build`: its folder or its protobase.config.js
```

Reads every [encrypted field](/reference/data-config/#encrypted-fields)'s column and prints its values per key id, the current one marked, its plaintext values, and each value that does not decrypt by record key, with why (`not-encrypted`, `malformed`, `unknown-key`, `failed-authentication`) and never the value. It also prints the history rows and undispatched changes that still hold a field's old values, encrypted values in fields that are not encrypted, and foreign keys `on update cascade` that change a record's key. It writes nothing, so it shows what `apply` would do. It exits with 1 when anything is plaintext, under a previous key, unreadable, misplaced or left in history, so a script can gate on it. It takes the keys from the environment and the `.env` nearest the current directory, like `serve`, and needs `DATABASE_URL`.

## `encryption apply`

```sh
protobase encryption apply [bundle]
protobase encryption apply --rebind people --from-table persons          # after a table rename
protobase encryption apply --rebind people.iban --from-column bank_iban  # after a column rename
```

Encrypts every plaintext value of the encrypted fields with the current key, encrypts values under a previous key again with it, and removes the fields' old values from the [history](/reference/history/) and the changes not yet dispatched. Values that do not decrypt are listed and left as they are; it exits with 1 when any remain. Its writes are captured by no event, history or webhook, and a value a write changes while it runs is left to that write. It refuses to run when a column holds values under none of its keys, such as with another key than the app's.

`--rebind <resource>[.<field>]` with `--from-table <table>` (as `.table()` wrote it) or `--from-column <column>` also takes values sealed where the field was before a rename, and seals them where it is now; running it again rebinds nothing more. It refuses a former place another resource still encrypts.

Run it at update time, after the migrations and before the new version serves, and again once an old version that wrote plaintext has stopped. It works over one database connection.

## `notifications vapid-keys`

```sh
protobase notifications vapid-keys
```

Prints a fresh key pair for [Web Push](/reference/notifications/#web-push) as `PROTOBASE_VAPID_PUBLIC_KEY` and `PROTOBASE_VAPID_PRIVATE_KEY` lines to paste into the environment or `.env`, and says to set `PROTOBASE_VAPID_SUBJECT` too. It reads no project, writes no file and makes no request.

## `users`

```sh
protobase users create <email> [--name <name>] [--role <role>] [--password-stdin | --generate-password | --no-password] [--github-id <id>]
                       [--organization <organization> | --all-organizations] [--org-role <role>] [--app-roles <a,b>]
protobase users list [--organization <organization> | --all-organizations]
protobase users roles
protobase users set-role <email> <role> [--organization <organization> | --all-organizations]
protobase users disable <email> [--organization <organization> | --all-organizations]   # and: enable <email>
protobase users delete <email> [--yes] [--organization <organization> | --all-organizations]
protobase users consent <email> <given|withdrawn> --source <text> [--at <time>]
```

Run inside a project with sign-in on (its config's `auth`, on unless `false`, or unless the config leaves `auth` out and sets `authenticate.jwksUrl`). Like `organizations` and `token`, it reads the `.env` nearest the project and needs `DATABASE_URL`. There is no web setup page, and [open sign-up](/reference/auth/#open-sign-up), when a project turns it on, waits for the first admin: the first admin is created here. The first user is always an admin, whatever `--role` says; later users get `--role`, or the project's default role (`auth: { roles, defaultRole }` in its config). `protobase users roles` lists the roles of the project; anything else is refused with that list. `set-role` also takes comma separated roles (`sales,accountant`). `--github-id` links the new user to a GitHub user id (the number, not the login), so signing in with GitHub, the app's own provider or the [platform's](/reference/auth/#platform-sign-in-providers), finds them whatever address GitHub reports; an id that signs in another user already is refused. `createUser(auth, { ..., accounts: [{ providerId, accountId }] })` does the same from code.

The password is typed at a hidden prompt with confirmation, read from stdin with `--password-stdin` (for scripts, e.g. `pass show erp | protobase users create me@example.com --password-stdin`), or generated with `--generate-password` and printed once; it must be 12 to 128 characters, the length the app requires of every new password. `--no-password` makes an account without one, which signs in by [emailed code](/reference/auth/#emailed-sign-in-codes), passkey or a sign-in provider, as with an app whose [sign-in policy](/reference/auth/#sign-in-policy) turns passwords off. A password is never accepted as an argument, since it would end up in shell history. `users list` prints email, role and creation date (and `disabled` for banned users), never credentials.

`delete` asks you to type the email back (or pass `--yes`), and needs a terminal otherwise. `delete`, `set-role` and `disable` refuse to touch the last admin, so the project cannot lock itself out. `disable` bans the user and revokes their sessions; tokens already issued stop working on their next request, and `protobase token` refuses disabled users. With [MCP](/reference/auth/#oauth-for-mcp-clients) on, it also disconnects their MCP clients. `enable` lifts the ban; the clients have to be allowed again. `protobase dev` prints the command that creates the first admin at startup while the user table is empty (see [`dev`](#dev)).

`consent` appends a user's choice on analytics as your deployment got it, given or withdrawn, to the app's [consent records](/reference/auth/#consent-records), with where (`--source`, such as `"support ticket 812"`) and when (`--at`, an ISO time, default now); it needs an app that keeps its own records.

With [organizations](/reference/auth/#organizations), `--role` is the user's global role (none by default), and `create` adds the new user to the organization `--organization` names, with `--org-role` (`owner`, `admin`, or `member`, the default) and `--app-roles` there, and without it to none, not to the default organization; the first user owns a named organization already when it had no members and is not the default one. The other commands act on [the pinned organization](#the-pinned-organization): `list` lists its members, or every user with `--all-organizations`. `set-role`, `disable`, `enable` and `delete` reach only its members, or any user with `--all-organizations`; they change the whole account, in every organization the user belongs to.

## `organizations`

```sh
protobase organizations list [--organization <organization> | --all-organizations]
protobase organizations create <name> --owner <email> [--slug <slug>] [--id <id>] [--members all]
protobase organizations add-member <email> [--organization <organization>] [--org-role <role>] [--app-roles <a,b>]
protobase organizations set-roles <email> [--organization <organization>] [--org-role <role>] [--app-roles <a,b>]
protobase organizations remove-member <email> [--organization <organization>]
protobase organizations add-app-role <role> --to owners [--organization <organization> | --all-organizations]
```

For a project with [organizations](/reference/auth/#organizations). The host acts as a superuser, so it may give any role. Every command but `create` acts on [the pinned organization](#the-pinned-organization): `list` lists it with its members, or every organization with `--all-organizations`; `add-member`, `set-roles` and `remove-member` change a membership in it, and refuse `--all-organizations`; `add-app-role` gives a role the project added later to its owners, or to every organization's owners with `--all-organizations`. `create` makes `--owner` the owner with every app role; `--id` keeps an existing tenant value, and `--members all` adds every other user, superusers as owners and everyone else as a member with their global roles moved onto the membership, for an app that ran as one organization. `remove-member` and `set-roles` refuse to leave an organization without an owner.

### The pinned organization

The `users` and `organizations` commands act on one organization, but for `users create`, which adds a new user only to an organization `--organization` names: the config's [`auth.organizations.default`](/reference/auth/#the-default-organization), or the one `--organization` names by its slug or id. They print it first, or `Every organization` with `--all-organizations`, which reaches every organization's people. An organization the database does not have is refused, naming it, and so is a project without `auth.organizations.default` unless the command gets `--organization` or `--all-organizations`.

The pin is a filter, not a boundary: whoever runs a host command holds the database's credentials, so it keeps a command from reaching another organization's people by accident, not on purpose.

## `migrate`

```sh
protobase migrate [connection string | --env VAR] [--plan] [--force]
```

Applies the project's `db/migrations/*.sql` that the database has not applied yet, in file name order, and the framework's own steps that `protobase.snapshot.json` records, as the runtime's [`migrate`](#build-serve) applies a bundle's: behind the same lock, which it only tries, stopping at once while another run holds it, recorded in the same `migrations.applied` and, by each file's own last statement, in `migrations.history` (see [The record of migrations](/guides/deploy/#the-record-of-migrations)), so a database either one migrated is current for the other. Every file runs inside a transaction, never its own: a file with `BEGIN`, `COMMIT`, `ROLLBACK`, `END`, `SAVEPOINT`, `RELEASE` or `PREPARE TRANSACTION`, or with a statement that cannot run in a transaction, such as `create index concurrently`, `vacuum`, or a `do` block or procedure that commits, is refused as it runs, naming the file, its transaction rolled back; such statements go in the file's `.after.sql`, the one way out of the transaction, which runs once it commits. The files apply in batches, each in one transaction, cut after a file with an `.after.sql`, whose statements run outside a transaction before the next batch, and after the last pending file that states the framework's model; the framework's steps and the files after that one are one transaction, so a run that stops or fails in it leaves none of them applied, and each `.after.sql` among those files runs once it commits, in their order, before the framework's own. A batch that committed stays applied when a later one fails, so a rename in a file that states the model stays even when the file after it fails. A file a stopped run left unfinished is finished first.

The framework's steps are those that bring the database from the model its newest row in `migrations.history` records to the snapshot's, the same steps [`migration`](#migration) compared, from the models alone: the auth store's steps and each schema module's own tables and functions go before the app's pending files, after the last pending file whose record states the framework's model, such as a [`--custom --record-config`](#migration) rename, so the app's migrations can use what they make; the objects the modules make on the app's tables, such as capture triggers, rollups and formulas, go after them, once those tables exist. Then a row records them in `migrations.history`, with the snapshot's `endsAt.id`, or that id with `#2`, `#3` and so on when the database has a row of it already, as a snapshot it comes back to, the name `protobase <version>` and what the snapshot decided; a model that changes without a statement, such as a formula field renamed over its column, gets that row alone; what cannot run in a transaction runs once that commits, and a stopped run finishes it. On a fresh database every file applies before the framework's steps but those after the last file that states the model, so an app file that uses a built-in schema, such as one that enqueues a job, must come after the last such file; one numbered between two such files runs before the jobs schema exists there, though an existing database that had it applies it. It refuses, applying none of them, when the snapshot does not record what the config and this version of Protobase need: run `protobase migration`, commit `protobase.snapshot.json`, and migrate again. A project without `protobase.snapshot.json` gets its files applied and none of the framework's steps, which `migrate` says, as between the two runs of [`import supabase`](#import-supabase), which records the snapshot as it loads the data. The app's migrations keep their own numbering, which the framework's steps, having none, never share.

It prints each file it applies, the framework's steps by part, and each `.after.sql` it runs, or that the database is up to date; a project with neither `db/migrations` nor `protobase.snapshot.json` applies nothing and says so, without asking for a connection. It loads the project's config, as `migration` does, for the names the steps take, so the project needs its packages installed. The URL comes as for [`scaffold`](#scaffold). A database whose record an earlier Protobase kept in `public.schema_migrations` has it copied into `migrations.applied` the first time. `--plan` is a dry run: it prints each `.after.sql` left unfinished, then each file not applied yet under its name, with its SQL and its `.after.sql`, and the framework's steps where they go among them, from a read-only transaction, and applies and records nothing; when a pending file that states the framework's model comes before the steps, it says they are found once that file is applied. `--force` lets a file that turns a [kept sign-in module](/reference/auth/#turning-a-module-off) on again apply while its tables hold rows, which come back into use; without it the file stops, naming each table with its count. `--extend <dir>` merges the config of that folder before the project's, as `migration --extend` did, so the steps take the names it gives. <gap>`migrate` cannot report where the tables it touched differ from the record's model, nor refuse a Postgres older than the supported one, because comparing them after applying, and `migration check --database`, are not implemented.</gap>

## `migration`

A project with auth migrations written before the snapshot starts it with `migration baseline`, against its database with those migrations applied; `migration` and `check` refuse such a project until then.

```sh
protobase migration [--dir db/migrations] [--extend <dir>] [--off keep|archive|delete] [--force]
protobase migration --custom <name> [--record-config] [--after]
protobase migration check
protobase migration baseline [--dir db/migrations] [--extend <dir>]
protobase migration contract [--hours 24]
protobase migration delete <module> [--hours 168]
protobase migration up
```

Rewrites the project's `protobase.snapshot.json` to the framework's schema the config and this version of Protobase need beyond it, so the change shows in the pull request as a change of that one file: it records, part by part, how far [`migrate`](#migrate) brings the database, each sign-in module's last step, each schema module's last step, the versions of its functions and the objects it makes for each resource, and in `endsAt.id` a random id that names the change, which `migrate` records in `migrations.history` (see [The record of migrations](/guides/deploy/#the-record-of-migrations)) with whether it is additive (see [Changes that break older code](#changes-that-break-older-code)). It writes no SQL of the framework's into `db/migrations`, so the app's migrations keep their own numbering. It writes a numbered file in `--dir` only for what the app's own data needs, such as the delete of the definitions of [user tables](/reference/user-tables/) a resource in code now owns (`NNN_owned_definitions.sql`), compared with `DATABASE_URL`; apply it with the project's other migrations. It writes nothing, the snapshot included, when nothing differs.

A sign-in module the config turns off is [kept](/reference/auth/#turning-a-module-off): on a terminal it asks what becomes of its tables, keep, archive or delete, keep being the default, and without one it needs `--off`. Archive and delete keep it as keep does until [`contract`](#signing-off-an-update) signs the update off. A kept module turned on again goes on from its step; with `DATABASE_URL` set and rows in its tables, it asks on a terminal whether to bring them back, and needs `--force` without one, and `protobase migrate --force` then applies it.

The snapshot describes the schema the project's migrations make: the sign-in store as the runtime reads it, each module that is on with its tables, columns and indexes under the names the config gives them, its last step, and whether every table whose rows belong to an organization has the column that names it, with `modelHash`, the SHA-256 of exactly that; what the migrations decided, the file it ends at with its id, its `format` and the version of Protobase that wrote it, the modules kept or archived, whether organizations were ever on and the default organization, and in `external` the store's relations Protobase did not make, such as the user view of [`users.keyTable`](/reference/auth/#a-view-over-another-systems-users), which no step alters; and `physical`, every schema, table, column and index name the store has. Its `model.modules` holds each built-in schema, each a module with numbered steps, such as the [jobs schema](/reference/jobs/#the-jobs-schema) (`jobs`), the [change capture](/reference/events/#migrations-and-startup) (`changes`) and its [history](/reference/history/#the-table) table (`history`), the [webhook subscriptions](/reference/webhooks/#subscriptions-in-the-admin-app) of `webhooks` (`webhooks`) and their delivery log with `deliveryLog` (`webhook_delivery_log`), the [workflows, versions and runs](/reference/workflows/#turning-them-on) of `workflows` (`workflows`) with their storage configurations and custom steps while those are on (`workflow_storage`, `workflow_custom_steps`), the [devices and history tables](/reference/notifications/#table-names) of `notifications` (`notification_devices`, `notification_history`), each unless a store of the app's own replaces it, the [comments table](/reference/comments/#the-table) (`comments`), the table of the bounces and complaints of [`mailFeedback`](/reference/email/#bounces-and-complaints) (`mail_feedback`), written before the change capture whose triggers capture its events, and the table of who unsubscribed from bulk mail of [`unsubscribe`](/reference/email/#unsubscribe) (`unsubscribes`), the [query role](/reference/assistant/#the-built-in-backend) of read-only queries (`query`), and the [rate limits](/reference/auth/#client-addresses) every instance shares of an app with sign-in, public forms, calls or workflows (`limits`), each at its last step and the version of the functions over it, with the names it takes from the config, such as the schema `events`, `webhooks.schema` or `workflows.schema` names, the notifications tables' names and columns and the users table they point at, and the triggers of each captured resource at a digest of their statements; it keeps one the config no longer needs as the migrations left it. That part of the file comes from the snapshot alone too, after the store's: the module's steps after its last one, then its functions where the snapshot has another version, then the triggers of each resource whose statements differ, such as one added or one whose field became sensitive; a file that replaces them with a version the code before does not run on says `-- protobase:breaks-older-code`. A name the config changes, such as `events.schema`, `webhooks.schema` or a notifications table's column, is refused, since Protobase does not write renames; so is turning sign-in on under notifications tables made without it, whose user column then points at no users table. With `DATABASE_URL` set, it refuses to write a module from its first step onto a database that has it already, as made by an earlier version's migration, and names `baseline`. The sign-in store's part of the file comes from the snapshot alone, without a database: the [steps](/reference/auth/#migrations) after each module's last one, those a newer Protobase ships included, each followed by its row in `auth_steps`; a snapshot whose store has no `auth_steps` yet, as a Protobase before 0.130 wrote it, is refused. Each runs only while `auth_steps` lacks it, so a database that has it already, such as one [`migrate-release`](#release-steps) brought to a newer release, skips it. With `DATABASE_URL` set, the checks of those steps run first against the database's rows, in a read-only transaction, and refuse as the step would, such as on two accounts with one provider and account id. A name the store has that the config changes, such as a table renamed in [`auth.tables`](/reference/auth/#table-and-column-names), is refused with what changed, since Protobase does not write renames: write it by hand with `--custom` and `--record-config`. A store a newer Protobase describes otherwise with no step to apply, such as personal access tokens now holding an organization's rows, gets a file that records it anew and changes nothing in the database. A step whose work cannot run in a transaction leaves it to the file's `.after.sql`, such as the batches that give each personal access token the [default organization](/reference/auth/#the-default-organization) when organizations turn on, and the index it builds concurrently. With organizations on or ever on, the file needs `organizations.default` in the config, and turning them on the first time over a store that may hold users needs `organizations.existingUsersRole`; it refuses without them, as `migration check` reports.

The app's own file holds what the config still needs of the app's data, compared with the database, under its own comment and named in the file name as in brackets: with [`userTables`](/reference/user-tables/#the-switch), the delete of the definitions of tables that resources in code [own now](/reference/user-tables/#taking-a-table-over-as-code) (`owned_definitions`). It is compared only with `DATABASE_URL` set, against the database with the project's migrations applied, and the command says so without it. The parts of the framework's schema the snapshot records follow. The jobs schema is recorded when the config has jobs, `webhooks`, `workflows`, `notifications` or `mailFeedback`, or uses the relay, or a resource has events, history, comments or an [AI field](/reference/ai/) or is a [time rollup](/reference/data-config/#keeping-it-up-to-date). The rollups and formulas module is written when a resource has [rollup or formula fields](/reference/data-config/#rollups-and-formulas) or is a [time rollup](/reference/data-config/#time-rollups) (`computed`): the `rollups` schema, then per field and rollup the columns, the functions and triggers that keep the rollups, and the tables, indexes and refresh functions of time rollups; a changed one is dropped and made again, and what sets a rollup's values or fills a time rollup runs once `migrate`'s transaction commits. The `derived` schema is written when a resource has [derived values](/reference/derived/), with each value declared and its fill enqueued, and a value no longer declared loses its state. The `effects` schema is written when a resource has [effects](/reference/effects/#state), with the triggers of each table with effects, and a table whose resource no longer has any loses its triggers. The schemas of user tables (`user_tables`) are written with [`userTables`](/reference/user-tables/#the-switch); the tables users add inside them are data, made while the app serves. The change capture is written when a resource has events, history, live updates, derived values or effects, another's derived values read it, or `mailFeedback` is on; its history table with history. A snapshot that records the `changes.notices` table of an earlier version keeps it as the migrations left it. The webhooks, workflows, notifications, [status](/reference/status/), [calls](/reference/calls/), comments, mail feedback and unsubscribe modules, the `realtime_relay` schema of [`realtime: { processes: 'many' }`](/reference/channels/#several-processes) and the `channels` schema of [`realtime: { sqlSends: true }`](/reference/channels/#from-sql) are written while the config turns their feature on, and none of them while it is off; turning a feature off later leaves its tables as they are. The [relay](/reference/realtime-relay/#sessions) module, the trigger that ends a deleted session's sockets and `realtime.members` with the triggers that keep it from channel records that list their members, is written with `realtime.relay`, and for an app with sign-in and a live resource, after the auth store's steps, since its trigger is on the sessions table. The query module, the role the [assistant's read-only queries](/reference/assistant/#the-built-in-backend) and those of [`mcpEndpoint.sql`](/reference/mcp/#sql-for-admins) run as with the function they run through, is written last when the command finds the built-in assistant's key or `mcpEndpoint.sql` is on (`query`), with the role's grants on each resource's table but those of the auth store: a resource added writes only its grants, and one removed takes them back. It reads the config merged with those of `--extend` as `dev` merges them, and the `.env` nearest the current directory.

#### Changes that break older code

Every change is additive, so the code still running while it deploys, and the version before it once rolled back, still runs on the database, or it breaks older code, and that code refuses to start rather than fail on a request, when the change moves the model the record holds (see [The record of migrations](/guides/deploy/#the-record-of-migrations)). `migrate` records the framework's steps as not additive when one of them takes from older code: a sign-in step that a trial on the database finds takes what older code reads, which turning a sign-in module off or on again does only when its steps do, a schema module's step that does not only add or replaces its functions with a version the code before does not run on, or an app file applied in their transaction, after the last that states the model, that takes from older code. With `DATABASE_URL` set, `protobase migration` applies the app's own file to the database in a transaction it rolls back, reads the schema before and after, and names what older code loses: a table, column, sequence, function or enum value dropped, renamed or moved, a trigger dropped, disabled or firing on fewer events, a table or column made again with its rows or values lost, a column whose type changes or that becomes `not null`, a required column without a default or one losing its default, and a new constraint or unique index on a table there already, which rows older code writes may break. A view, function, trigger or generated column made again is not lost, and taking back a privilege, which only narrows access, is always allowed. What the app's own file would take is refused before anything is written, naming it, with the way through: write the change by hand with `--custom` and mark the file `-- protobase:breaks-older-code`. Protobase's own parts keep what older code still reads, such as the triggers of a resource that no longer has events, history or live updates while another resource is still captured, so the dispatch job drains what they capture; they follow the resource's fields, so a field made sensitive is no longer copied. Once no resource is captured, the change capture drops them, which breaks older code; so does the function and trigger of a rollup field the config no longer has, which the next change drops. A rename or a move is always one change that breaks older code, with no view or trigger in between. A column Protobase adds is retired rather than dropped once the config no longer needs it: the column of a rollup or formula field the config no longer has stays as it is, and putting the field back finds it, with its values; the columns a [sign-in module turned off](/reference/auth/#turning-a-module-off) adds to the tables still on stay under their names, watched for the writes older code still makes, and are in use again, with their values, once it is on again. A resource field's column is the project's own, as is its table: removing the field writes nothing, and dropping the column is a hand-written file marked `-- protobase:breaks-older-code`. [`contract` and `delete`](#signing-off-an-update) write their statements under `-- protobase:contract <id>`, naming the migration that stopped older code from using what they take. <gap>A sign-in step that takes from older code cannot carry `-- protobase:contract` because steps naming the migration that stopped older code from using what they take is not implemented.</gap> A [time rollup](/reference/data-config/#time-rollups) that changes has its table made again and filled from its source, which loses no rows, as its comment marks it as Protobase's: only the columns older code reads that it no longer has are named.

- `--custom <name>` writes an empty numbered file, `NNN_<name>.sql`, with Protobase's lines and `-- protobase:custom`, for statements you write by hand; its row in `migrations.history` takes the framework's model from the database's newest row, it leaves the snapshot as it is, and `migrate` applies it after the framework's tables and functions, so it can use what they make, and before the objects the framework makes on the app's tables, so it cannot use a column those add in the same run: such a column needs a deploy of its own first. That holds while no pending migration that states the framework's model, such as a `--record-config` rename, comes after it: the framework's steps follow the last of those, so on a fresh database, which applies every file, a hand-written migration written before the newest of them runs before them. <gap>A hand-written migration that such a migration follows cannot use a schema module's tables on a fresh database because applying the framework's steps before each migration that states the model is not implemented.</gap> Say what it is among its `-- protobase:` lines, which `check` requires: `-- protobase:additive` once it only adds, which `check` verifies with Postgres's own parser, statement by statement, passing only what adds, such as a new table (not `if not exists`, which may find one with rows), a nullable or defaulted column, a plain index, a constraint or unique index on a table the file makes, a new enum value, a trigger dropped and made again on its table, and `create or replace` of a view or function, which Postgres refuses when its columns, arguments or result change; a dropped default, a renamed enum value and a `delete` inside an `insert` or `update` count as taking from older code; or `-- protobase:breaks-older-code` when it takes from older code what it reads, such as a rename or a dropped column. Either way `migrate` records it as not additive unless it says `-- protobase:additive`. Write the statements above the statement that records it, which stays last; `migrate` fills in its hash and whether it is marked additive from the finished file. With `--record-config`, the snapshot takes the sign-in store's names as the config has them now, each module at the step it was, and ends at the file, which states that model: the file is where you make the store match, such as a rename, it says `-- protobase:breaks-older-code`, and `migrate` applies it before the framework's steps. Write such a rename in a deploy of its own, once the database has the snapshot's schema. With `--after`, it also writes an empty `NNN_<name>.after.sql` beside it, for statements that cannot run in a transaction, such as `create index concurrently if not exists`, which `migrate` runs once the file commits (see [The record of migrations](/guides/deploy/#the-record-of-migrations)).
- `check`, for CI, writes nothing and exits 1 with a line for each problem: a config or Protobase version that needs steps the migrations lack, of the sign-in store or a schema module, or a schema module the snapshot does not record at all, a name the config changed, two files that share a number when two or more of them state the framework's model, such as two renames from merged branches, a snapshot that ends at a file that is not the newest one stating that model or whose model does not match its `modelHash`, a hand-written file that says neither `-- protobase:additive` nor `-- protobase:breaks-older-code`, says both, has a statement marked `-- protobase:contract`, which only Protobase writes, or is marked additive while a statement does not only add, and a `-- protobase:contract <id>` that names its own file or one after it. It also prints a `warning:` line, which leaves the exit code alone, for each statement the `squawk-cli` linter finds that holds a lock blocking reads while it scans or rewrites a table, such as `set not null` or a column type change, and for each statement of a file Protobase wrote that takes from older code without `-- protobase:contract`, such as a formula's column made again.
- `baseline` describes, once, what the project's earlier migrations made that the snapshot does not record: each schema module the config needs, such as a jobs schema an earlier version's `protobase migration` wrote, read from its catalogue as the step pg-boss's version is at and the version Protobase's functions carry, and refused at a pg-boss version no step records, or a change capture, read as its first step once the outbox is there, `capture()` at its version when its body is the one this version writes, and each resource whose table has triggers calling it, which the next `protobase migration` writes again when they are not the ones the config makes, and refused for an outbox without its `database_role` column or a history table without its indexes, or the rollups and formulas, read as their first step once the `rollups` schema is there, and each rollup's column, formula's column, rollup's function and trigger, and time rollup's table and refresh function found, current when it is what this or, for a rollup or formula, an earlier version made of the config, else made again by the next `protobase migration`, as a time rollup an earlier version made is, and refused where the column or table is the project's own or a rollup's column is of another type, or the `derived` schema, read as its first step once its tables, sequence and indexes are there, with each value `derived.declared` marks, and refused without the sequence, the pending table or their indexes, or the schemas of user tables, read as their first step once every part is there, and refused for a definitions table made before organizations, or the tables of webhooks, workflows and notifications, each read as its first step once its tables are there with every index and, for a devices or history table of the app's own, each column under its configured name and the foreign key to the users, the webhooks' functions at the version their comments carry and the workflows' at version 28, the statuses table read as its first step once it has its columns and the foreign key to the users, the calls schema as its first step once its tables are there and its second once its guest tables are too, the `realtime_relay` and `channels` schemas as their first step once their tables are there, `channels.send()` too, the comments, mail feedback and opt-outs tables as their first step once each is there with every index, the query role as its first step once it and the `query` schema are there, with its function at version 1 when it is the one this version writes, owned by the role and not executable by everyone, each resource whose table it reads, and each table it reads that no resource has, which the next `protobase migration` takes back, and the relay's trigger and `realtime.members` functions at their versions with each listed channel whose triggers are the ones this version writes, enabled on its table and its partitions, else written again by the next `protobase migration`, and refused at an older version or shape no step records, such as webhooks without the indexes their version 2 added, a devices table without its session column, a feedback table whose recipient a complaint cannot leave out, or `realtime.members` functions before their version 3; in a project without a snapshot, the sign-in store too. It writes `NNN_baseline.sql`, which changes nothing and records itself, and the snapshot with them, after which `protobase migration` writes only what they lack. For the sign-in store, it starts the snapshot of a project whose store came from auth migrations written before it, such as an app's existing `db/migrations/*_auth.sql`, once: run it with `DATABASE_URL` pointing at the database with those migrations applied. In one read-only transaction it reads the steps the store records in `auth_steps` and the tables of the store's schema, and writes `NNN_baseline.sql`, which changes nothing and records itself in `migrations.history`, and `protobase.snapshot.json` describing the store as it is: each module the config has on at the step it records; a module that is off but has tables as kept; organizations as ever on when a table whose rows belong to an organization, such as `member`, has the column that names it; and the user table as external when the config reads it through [`users.keyTable`](/reference/auth/#a-view-over-another-systems-users), so no step writes to it; a user table the database has as a view needs `users.keyTable`, naming the table that holds the user ids, and is refused without it. `auth_migrations` stays as it is, read no more. Apply the file with the project's other migrations, then run `protobase migration`, which writes only the steps the store lacks, and nothing for a current store. It refuses a project whose snapshot records every schema module the database has, a store that records versions in `auth_migrations` without `auth_steps`, which no step of this version reads, a store without either record, one made before 0.48, which the `protobase auth migration` of an earlier Protobase adopts first, a version this Protobase does not ship, and a table a recorded step made that the schema lacks under the name the config gives it, such as one renamed since, naming each. <gap>`baseline` cannot refuse a column renamed since a step made it because recording which columns each step adds is not implemented.</gap> The first `protobase migration` after it keeps the organization of each personal access token that has one, and refuses one without, naming it, rather than give it the [default organization](/reference/auth/#the-default-organization): no other column says where a token works.
- `up` rewrites the snapshot in this version's format. Every other command refuses a snapshot of an older format, and one of a newer format, which only a newer Protobase reads.

#### Signing off an update

An update that turned a sign-in module off with `--off archive` or `--off delete` keeps its tables, as keep does, until you sign it off: once the update counts as successful, `protobase migration contract` writes the next numbered file, `NNN_contract.sql`, which archives each such module. Every statement in it carries `-- protobase:contract <id>`, naming the change that turned the module off, the snapshot's `endsAt.id` then, and the file says `-- protobase:breaks-older-code`. Its first statement refuses, so `migrate` applies none of it, until `migrations.history` has that change's row, a migration applied after it, as the next update applies one, and `--hours` (24 by default) since it was applied. The archive moves the module's tables, with their rows, to the schema `protobase_archive_<n>`, `<n>` being the file's number, after dropping every foreign key between them and the tables still on, in either direction; renames each column the module added to the tables still on to `<column>_archive`; watches both in `retired.writes`, a table's writes under the column `*`; and takes every privilege on that schema and its tables and sequences from each role that owns or holds one, from everyone, and from the role applying the file, so the app's roles get `permission denied`. The snapshot moves the module from `decisions.modules.kept` to `decisions.modules.archived`, with the schema, its tables and the archived columns. A module turned on again after its archive starts from its first step under the live names, with its rows in `auth_steps` reset, as fresh empty tables, except a column it leaves in use while off, such as a personal access token's `organization_id`, which keeps its values and its steps and gets back the foreign key the archive took, not checked against rows whose organization the archive holds, which no longer work; the archive stays as it is, still refused, until it is deleted, and there is no restore from it. Turning it off again with archive or delete is refused while that archive is there.

`protobase migration delete <module>` writes the file that removes an archived module for good, never written on its own: its statements, each under `-- protobase:contract` naming the sign-off's file, refuse until that file was applied `--hours` ago (168 by default), and while `retired.writes` counts a write of an archived table or column within those hours, or does not watch one. It then drops the archived tables, the schema once nothing else is in it, and each `<column>_archive`, and, while the module is still off, its rows in `auth_steps`; the snapshot no longer lists it as archived. Archive and delete differ only in the choice the snapshot records: what removes the tables is always `delete`. Dropping what a module retired takes three applications of the migrations, each in an update of its own: the one that turns the module off stops every reader and writer; the sign-off comes in a later one, once another migration was applied after the off file and `--hours` passed since it; and the delete in one after that, `--hours` after the sign-off.

When two branches each change the framework's schema, both rewrite the snapshot, so merging the second reports a conflict in `protobase.snapshot.json`, and the commands refuse until it is resolved. On the second branch, take the other branch's snapshot, delete this branch's new migrations that record the framework's schema, and run `protobase migration` again: it records the second branch's changes on top of the other's. A `--custom --record-config` rename on this branch has statements of its own: copy them out before deleting it, run `protobase migration` with the config as it was before the rename, then put them in a new file that `protobase migration --custom <name> --record-config` writes with the config as it is now, so they apply after the other branch's and after the migration that makes what they rename. Delete and write again only files no shared database has applied: `migrate` knows a file by its name, so on a database that applied the deleted file, the new one runs its statements again. A database of your own that applied them is made again from the merged migrations. A migration of the app's own may share its number with one that records the framework's schema; they apply in name order.

```sh
bun run protobase migration       # rewrites protobase.snapshot.json for what the config enables
bun run protobase migration check # in CI: exits 1 when the snapshot lacks a change of the config
bun run db:migrate                # protobase migrate: applies the app's migrations and the framework's steps
```

## `buckets rebuild`

```sh
protobase buckets rebuild <resource>                     # every bucket
protobase buckets rebuild <resource> --from 2026-07-01   # from the bucket of that day's first hour on
```

Recounts a [time rollup](/reference/data-config/#keeping-it-up-to-date)'s buckets from the one `--from` falls in, or all of them without it, in one statement through the rollup's refresh function, such as after importing records older than its `late`. `--from` takes a date or a date and time, such as `2026-07-01T10:00`, in UTC unless it names a zone (`2026-07-01T10:00+02:00`); anything else stops with an error naming it. It writes only the rollup's table, and refuses a resource that is not a time rollup. It reads the `.env` nearest the current directory and needs `DATABASE_URL`.

## `effects rerun`

```sh
protobase effects rerun <effect>
```

Queues every record that owns the [effect](/reference/effects/#running-it-again)'s outside objects as an update from the record to itself, a page of 500 at a time, then the effect's run, which the app's workers take, such as after config the records do not hold changed. A change of a record that lands meanwhile still wins. It refuses a name no resource's effect has, naming those it has. It reads the `.env` nearest the current directory and needs `DATABASE_URL`.

## `relay app`

```sh
protobase relay app
```

Prints the app's entry for the apps file of [Realtime](/reference/realtime-relay/), as JSON: its `id`, `api_keys` and `ticket_keys` from `realtime.relay`, or else `PROTOBASE_REALTIME_RELAY_APP`, `PROTOBASE_REALTIME_RELAY_API_KEY` and `PROTOBASE_REALTIME_RELAY_TICKET_KEY`, and in `origins` the origin of the app's `url` (or `PROTOBASE_URL`); in `client_events` each channel resource's [client events](/reference/realtime-relay/#client-events), those of its conversation pages with `members` when it declares no `channels`, with `typing` on those whose conversation page types; in `open_channels` the prefixes of the channels of [supabase-js topics](/reference/realtime-relay/#supabase-js-topics), `sb:`, `sb-private:` and `sb-presence:`, with 10 MiB a second for them all; with [presence](/reference/realtime-relay/#presence), `presence` with the app's presence endpoint at that `url`, the presence key (or `PROTOBASE_REALTIME_RELAY_PRESENCE_KEY`) and a `grace_seconds` of 30. Its `client_events`, `open_channels` and presence path and grace are the bundle manifest's [`realtime`](#the-manifest). Add the relay's limits and options to it there, and in `changes` the id of the changes service its live queries register with. It reads `protobase.config.ts` with `command: 'tool'` and the `.env` nearest the current directory.

## `relay changes-key`

```sh
protobase relay changes-key
```

Prints the key protobase-changes opens the app's [live tokens](/reference/live/#live-tokens) with, 32 bytes as base64url, derived from `realtime.relay.ticketKey`, or else `PROTOBASE_REALTIME_RELAY_TICKET_KEY`: write it to the file protobase-changes' config names in the app's `key_files`. A new ticket key gives a new one, so list both while tokens of the old key are in use. It reads `protobase.config.ts` with `command: 'tool'` and the `.env` nearest the current directory.

## `import supabase`

```sh
protobase import supabase [<connection> | --source-env <variable>] [--env DATABASE_URL] [--dir db/migrations] [--config config]
                          [--storage-url <url>] [--storage-key-env SUPABASE_SERVICE_ROLE_KEY] [--yes]
```

Turns a Supabase project's database into the project in the current directory, in two runs with the project's migrations between them. It needs PostgreSQL's `pg_dump` and `psql` on `PATH`, of the Supabase database's major version or newer, and reads the `.env` nearest the current directory for the project's database (`--env`).

1. **The first run** takes the Supabase database's connection string, for its `postgres` role (the session pooler's or the direct one; the transaction pooler cannot hold the snapshot the dumps share). It fails unless the database has Supabase's `auth` and `storage` schemas and its `supabase_admin` role, and while `auth.users` has single sign-on (SAML) users, which Supabase opens only through their identity provider and Better Auth would find by email, so the import cannot carry them over. It then says how many share their address with another user and how many have one of their own, and prints `select id, email from auth.users where is_sso_user` to list them rather than their addresses. Deleting a user in Supabase deletes or breaks the app's rows that reference it, so what to do about these users is the developer's decision, made in Supabase before importing again. It notes the Supabase CLI's `supabase/config.toml`, `supabase/migrations/` and `supabase/functions/` when the checkout has them. It converts `supabase/functions` into the project's `functions/` (see [functions moved from Supabase](/guides/api-functions/#functions-moved-from-supabase)): `Deno.serve(handler)` and std's `serve(handler)` become `export default defineFunction({ supabase: true }, { fetch: handler })`, an existing default export is wrapped the same way, so each function also answers at `/api/sb/functions/v1/<name>`, `npm:`, `jsr:` and esm.sh imports become bare imports of packages it adds to `package.json`, `Deno.env.get(name)` becomes `process.env[name]`, `EdgeRuntime.waitUntil` becomes `waitUntil` of `@protobase/server`, a function with `verify_jwt = false` in `config.toml` becomes public (`{ public: true, supabase: true }`), and `_shared` and the like are converted beside them. It stops before anything else when `functions/` already has one of their names. It dumps `auth`, `storage` and every schema the app made, schema and data apart, as of one snapshot, leaving out the platform's own migration tables, and writes the schemas as the project's next migration, `NNN_supabase_schema.sql`. It asks the project's database which of the app's extensions its role may create, by trying each in a transaction it rolls back: Postgres alone allows the trusted ones, Supabase's Postgres image all it allowlists, such as pg_net, pgmq and Vault. The migration creates those first, then, where pg_net is among them and the app has Database Webhooks, the `supabase_functions.http_request` function their triggers call, over pg_net; then the dump without what fails there, as comments: grants and default privileges for `dashboard_user`, `supabase_*`, `authenticator` and `postgres`, statements about the `public` schema, Realtime's publication, pgsodium's security labels, the views that decrypt with it and the triggers that encrypt with it, database webhooks without pg_net, functions in plv8, plls or plcoffee where the database has no such language, and a timescaledb hypertable's insert-blocking trigger. It then writes `NNN_supabase_users.sql`, the nullable columns Better Auth needs on `auth.users` (`name`, `email_verified`, `image`, `app_role`, `banned`, `ban_reason`, `ban_expires`) and GoTrue's `'authenticated'` as the default of `role` and `aud`. It writes `NNN_supabase_realtime.sql`, which makes `realtime.messages`, `realtime.topic()`, and Supabase's `realtime.send()` and `realtime.broadcast_changes()`, so the app's triggers and SQL that broadcast from the database keep running, with the source's row security policies on `realtime.messages`, which authorized its private channels; a policy that names only Supabase's own roles is left out as a comment. It turns on the [Supabase-compatible API](/reference/supabase-rest/#turning-it-on) in `protobase.config.ts`, with `supabaseApi: { rpc: [...] }` listing the functions of the `public` schema, but trigger functions and those of extensions, that `anon` or `authenticated` may execute in the source, and, when one of them may execute one, or a procedure or aggregate of the schema, without a grant of its own, through `PUBLIC`, which the app takes from the `public` schema's functions, or through a role it is a member of, writes `NNN_supabase_function_grants.sql`, which grants it by name. A function in a language the project's database does not have is listed in `rpc` but gets no grant, since the migration leaves it out: rewrite it, then grant it to the roles that could execute it on Supabase. An extension's function in `public` gets no grant either: grant the ones the app's policies, views, column defaults or functions call to the roles that could execute them on Supabase. It points the app at `auth.users`: the `auth` of `protobase.config.ts` gets `tables: { user: { name: 'users', columns: { role: 'app_role' } } }`, `users: { metadata: 'raw_user_meta_data', guardedSchemas: ['auth'] }`, `passwordHashes: ['bcrypt']` and `generateUserId: 'uuid'`, or the config gets an `auth` of them when it has none (see [an existing users table](/reference/auth/#an-existing-users-table)). It clears the snapshot's framework model when `auth.users` replaces Protobase's own user table. The project's app module installation records stay in the snapshot, including disabled modules. The second run records the new framework model. It stops before writing anything when a migration of the project states the sign-in store's model, such as a rename written by hand, when the project has no `protobase.config.ts`, or one whose `auth` is not an object it can see, or when the project's database has a schema the dump creates already, such as an `auth` schema. The project's database needs the roles `anon`, `authenticated` and `service_role` that the dump's grants and policies name; the command makes them when its role may, and otherwise stops, naming them. The data dump goes to `supabase-import/`, which it adds to `.gitignore`, since it holds every row and the users' password hashes. Where the project's database can create Vault, pgmq and pg_cron, `supabase-import/replay.sql` holds what a dump cannot carry: Vault's secrets with their values, read decrypted since only Supabase's key opens their ciphertext, pgmq's queues with their messages, since pgmq owns their tables, and pg_cron's jobs, which live in its own schema.
2. **Apply the migration** with the project's other migrations, such as `bun run db:migrate`.
3. **The second run**, without a connection string, loads the data in one transaction, with the app's triggers off so a sign-up trigger on `auth.users` does not run again for users who already have their rows, and fails the transaction unless every table holds the source's number of rows. In the same transaction it makes Vault's secrets and pgmq's queues again through `vault.create_secret`, `pgmq.create` and `pgmq.send`, each message with its headers and the time it becomes visible. Where the project's database has pg_cron, as Supabase's Postgres image does when it serves that database, it schedules pg_cron's jobs again there with `cron.schedule`, run by the importing role, an inactive one inactive. Elsewhere it writes each job of plain SQL as a [recurring job](/reference/jobs/#recurring-jobs) of its own in `jobs/`, of the same name, schedule and `cron.timezone`, that runs its SQL as the app's database role, tried once each time as pg_cron did, and declares it in the `jobs` of `protobase.config.ts` (or writes one); they run once [`migration`](#migration) has added the jobs schema. Recurring jobs wake an app that sleeps, so they run where a host stops an idle app too. A job that calls what the database lacks, such as pg_net's `net.http_*`, `cron` or Vault, an inactive one and a schedule recurring jobs do not take, such as `30 seconds` or `$`, stay in the report, as does a job of another database. It loads only into empty tables, deletes the data dump and the replay, runs [`scaffold`](#scaffold) on the imported tables of the app's schemas (not `auth` or `storage`), giving the tables of the `supabase_realtime` publication [`.live()`](/reference/live/), so open pages hear of their changes over the realtime relay, records Better Auth's other tables next to `auth.users` in `protobase.snapshot.json`, with the rest of the framework's schema the config needs, which `protobase migrate` applies, then writes `NNN_supabase_accounts.sql`, and writes `supabase-import/report.md`: the rows loaded, the API keys `/api/sb` needs and the `createClient` change to the app's `/api/sb` and its publishable key, the imported tables' size against the Starter plan's 500 MB, each sign-in provider's identities, what it made again, the tables it made live, and what needs a person: the pg_cron jobs it could not carry over, each with why, Realtime tables it made no resource of, Vault secrets by name and pgmq queues where the database has no such extension (and partitioned queues), the columns pgsodium encrypts, still holding Supabase's ciphertext, whose values to export decrypted in Supabase before declaring them [`.encrypted()`](/reference/data-config/#encrypted-fields) and running [`encryption apply`](#encryption-apply), the extensions it cannot create, hypertables and plv8, plls or plcoffee functions to convert, triggers that call out over HTTP without pg_net, the converted Edge Functions with the packages to install and the code the conversion left (`deno.land/x` imports, Deno's file, KV and WebSocket APIs, `Supabase.ai`), and the indexes [`doctor`](#doctor) finds missing. `NNN_supabase_accounts.sql` fills the user columns from what Supabase Auth recorded and leaves them empty where it recorded nothing: the name from `raw_user_meta_data`'s `full_name` or `name`, the picture from its `avatar_url` or `picture`, `email_verified` from `email_confirmed_at`, and a ban from `banned_until`, which Better Auth lifts once it has passed. It gives each password of a confirmed address, as Supabase hashed it, a `credential` account (a user who never confirmed theirs signs in by code or resets the password, since GoTrue refused their password sign-in too), and each identity of a social provider an account under Better Auth's name for it (`azure` is `microsoft`, keyed on the `oid` claim; `linkedin_oidc` is `linkedin`, `slack_oidc` is `slack`, `x` is `twitter`), unless its user has an address they never confirmed, since GoTrue refused that sign-in too. Email, phone, anonymous and single sign-on identities and sessions do not carry over. <gap>The import cannot carry over MFA factors because that is not implemented.</gap> <gap>The import cannot carry over passkeys because that is not implemented.</gap>
4. **Apply the migrations** again. Supabase's users then sign in with their own passwords, and with a social provider once it is in the `socialProviders` of the config's `auth`; new users get a UUID in `auth.users`, so the app's triggers there run for them.

5. **Storage's files**: with `--storage-url https://<ref>.supabase.co` and the project's secret key in the variable `--storage-key-env` names, `SUPABASE_SERVICE_ROLE_KEY` by default, the second run, or any run after it, copies the bytes of every object in `storage.objects` from the Supabase project's Storage API into the app's [Storage file provider](/reference/supabase-storage/#where-things-are-kept), where [`/api/sb/storage/v1`](/reference/supabase-storage/) serves them, with the type and cache control the rows recorded. It streams each object, checks its byte count against the size Supabase recorded and its MD5 against the ETag where that is one, and deletes a copy that does not match. It first prints each bucket's size and stops when what is left to copy and what the provider holds exceed the provider's `max_bytes`, unless `--yes`. An object that fails does not stop the rest; the run then fails, listing them in `supabase-import/storage.md`, and a rerun copies only what the provider does not hold yet. The key goes only in the requests' headers, never in a file. Plain `http://` is accepted only for a local Supabase on `localhost`, `127.0.0.1` or `[::1]`, such as `supabase start`'s `http://127.0.0.1:54321`, since the key bypasses every Storage policy; a download Supabase answers with a redirect is not followed, so the key goes to no other host, and that object fails.

An agent with the `supabase-move` skill of [`skill install`](#skill) finishes what the report leaves: it rewrites each item, checking the project's database for the extensions an item needs, and runs `doctor` and the typecheck until both pass, leaving the values of Vault's secrets for you to enter. It keeps `supabase/functions`, the Deno originals the app no longer runs, out of the typecheck through the `exclude` of `tsconfig.json`, and removes the folder only when you say so.

Remove `supabase-import/` to import again.

## `ios` and `android`

```sh
protobase ios dev [--target <id>] [dev's options]
protobase android dev [--target <id>] [dev's options]
protobase ios run [--api <url>] [--target <id>] [--team <id>] [--extend <dir>]
protobase android run [--api <url>] [--target <id>] [--extend <dir>]
protobase ios open [--api <url>] [--extend <dir>]
protobase android open [--api <url>] [--extend <dir>]
protobase ios build --app-version <x.y.z> --build-number <n> [--api <url>] [--out mobile-release] [--extend <dir>]
                    [--team <id> [--certificate <name> --profile <name>]]
protobase android build --app-version <x.y.z> --build-number <n> [--api <url>] [--out mobile-release] [--extend <dir>]
```

Builds the project in the current directory as an iOS or Android app with Capacitor, from the `mobile` section of its `protobase.config.ts`; without one it stops and says what to add. `--extend <dir>` (repeatable) merges an [extension](/reference/config/#extensions)'s `protobase.config.ts` before the project's, as `build` does. See [A mobile app](/guides/mobile-app/).

- It installs `@protobase/mobile`, of the CLI's version, which pins Capacitor and its plugins, with the section's `plugins` into `.protobase/mobile/` with npm, when that changed, and on every run for a package from a local folder, given as `file:` or a path such as `../my-plugin`, which npm copies. When such a folder's dependencies are not the versions installed, it removes the workspace's `node_modules` and `package-lock.json` so npm resolves them again, and stops when a pin is still not met, as when two packages pin one dependency at different versions. It builds the app's files as [`build`](#build) does and keeps only `public/`, as built; writes `capacitor.config.json`, which names the API origin the app adds to its page, compiling in only the section's plugins; and generates the platform's native project again, replacing the last one.
- `--api` is the server the app calls, the app's `url` by default: an http or https origin, plain http only to `localhost`, `127.0.0.1` and, on iOS, `[::1]`, or on Android `10.0.2.2`. An Android app calling `localhost` gets the port forwarded.
- `run` runs the app on `--target`, or asks for one. On iOS, `--team` writes the Apple team id into the generated project and builds it once with xcodebuild allowed to create the development profile and register the device, `--target` or the one connected device, before Capacitor runs it there. `open` opens the native project in Xcode or Android Studio.
- `dev` starts [`dev`](#dev), with its options, and once it is ready runs the app as `run` does, opening the dev server on `localhost:<port>` instead of its own files, so it reloads as you save; `protobase dev --ios` and `protobase dev --android` do the same. `dev --ios` and `dev --android` together are refused, and so is `--target` without one of them. The app opens the dev server over plain http on `localhost`, so iOS runs it on a Simulator, and Android on an emulator or on a phone on USB, which reaches it through a forwarded port; an iPhone cannot reach it, and `ios dev` takes no `--team`. Ctrl+C stops Capacitor first, which takes the dev server's address back out of the native project, then the dev server, and the command exits. When the dev server's API process ends, the app's run is stopped and the command exits with the API process's code, or 1 when that is 0, as `dev` does; when Capacitor fails, the dev server is closed and the command fails. With `--api`, the dev server is the admin app alone on that API, as with `dev`. The environment npm and Capacitor get is taken before the dev server starts, so the database URL it sets never reaches them.
- `build` makes a signed release, an `.aab` (Android) or `.ipa` (iOS), and copies it to `--out`, which ignores itself in git when the command creates it, as `<appId>-<version>-<build number>`. Android signs through Gradle with the keystore, alias and passwords in `PROTOBASE_ANDROID_KEYSTORE`, `PROTOBASE_ANDROID_KEY_ALIAS`, `PROTOBASE_ANDROID_KEYSTORE_PASSWORD` and `PROTOBASE_ANDROID_KEY_PASSWORD`; iOS archives and exports with xcodebuild for `--team`, letting Xcode create certificates and profiles with the account in its settings, or with the App Store Connect API key in `PROTOBASE_IOS_API_KEY_PATH`, `PROTOBASE_IOS_API_KEY_ID` and `PROTOBASE_IOS_API_KEY_ISSUER`; `--certificate` with `--profile` signs manually through Capacitor's build.
- A release calls an https server that is not this machine, and `--app-version` (one to three numbers) and `--build-number` (1 to 2100000000) are required.
- npm and Capacitor get the CLI's environment without any variable named in the current directory's `.env*` files, nor the four `PROTOBASE_ANDROID_*` signing variables, which only Gradle gets, and with `CI=true`, which keeps Capacitor's telemetry off. The project's config, its extensions' configs and the web build run inside the CLI with no `PROTOBASE_ANDROID_*` variable left in its environment, even one the project's `.env` sets.
- It prints the workspace, the API origin and the native fingerprint, which the app also sends in its user agent as `ProtobaseNative/<fingerprint>`: a hash of the native packages `@protobase/mobile` pins, at their versions, its own native contract, and the section's `plugins`, at the versions they give. A [mobile release](#mobile-releases) runs only on a binary of its own fingerprint. A Protobase release that pins the same native packages and keeps the same native contract keeps it; raise a plugin's version when the app's files start using a newer native feature of it, which changes it.
- With `mobile.publicKey`, the Android and iOS app get the [live updater](#the-live-updater), unless the app runs live (`ios dev`, `android dev`), the app's files name no build time, or the API is neither https nor http to `localhost`, `127.0.0.1` or `[::1]`, which only iOS's `--api` accepts; it prints a note why when it leaves it out. An Android `--api` of `10.0.2.2`, the emulator's host, gets no live updater. On Android, http to `localhost` or `127.0.0.1` works only in a debuggable app, as `run` builds it: a release build's live updater does not load with one.

## `mobile keys`

```sh
protobase mobile keys
```

Prints a fresh RSA key pair for the app's [live updater](#the-live-updater): `PROTOBASE_MOBILE_SIGNING_KEY=<key>`, on one line with its newlines written `\n`, for the environment [`build`](#mobile-releases) runs in, a secret never to commit, and the public key, PEM, for `mobile.publicKey`. It reads no project and writes no file.

## `token`

```sh
protobase token <email> [--role <role>] [--client <name>] [--ttl 15m] [--organization <slug|id>] [--verified-only]
protobase-serve token <bundle> <email> [--role <role>] [--client <name>] [--ttl 15m] [--organization <slug|id>] [--verified-only]
```

Prints a signed bearer token with the [`api` and `mcp` scopes](/reference/auth/#tokens-and-roles) for an existing user. The lifetime is `30s`, `15m`, `24h`, ... up to 24 hours, default 15 minutes. With [organizations](/reference/auth/#organizations), `--organization` names the one the token works in; without it, the token works where a new session of the user would start. Only the token goes to stdout and errors go to stderr, so it composes in scripts:

```sh
curl -H "Authorization: Bearer $(protobase token me@x --role sales)" http://localhost:23456/api/v1/orders?page_size=1
```

Pass `--role sales` to choose a role the person holds globally or in that organization. If the person holds one role, both commands select it automatically. With several roles, they ask on stderr if stdin is a terminal. Otherwise they stop and list the choices. The role last used in the app has no effect.

Pass `--client "Import script"` to identify a script acting for the user. The [token](/reference/auth/#tokens-for-scripts-and-curl) carries that name in its client ID. Use a nonblank name of up to 100 characters.

Use `protobase token` from the source project or `protobase-serve token` with the built bundle's directory or config module. The runtime command uses the app's sign-in settings and `DATABASE_URL` from the deployment. It needs an existing auth schema and starts only the auth instance.

Both commands refuse banned or missing users. Pass `--verified-only` to also require a verified address in the app's user store, including a custom user table. With `auth.mcp` on, the same token works as a bearer token at [the app's MCP endpoint](/reference/mcp/#using-a-cli-token). Write approvals still apply.

## `skill`

```sh
protobase skill install [name]
```

Copies the agent skills of this CLI's version into the current project, or only the one `name` names. `protobase`, the protobase agent skill, goes to `.agents/skills/protobase/` (read by Codex, Cursor, OpenCode and Amp) and `.claude/skills/protobase/` (read by Claude Code): a short `SKILL.md` with the everyday workflow and the checks before calling a change done, and the guides and reference of this version as files it points to. `protobase-cloud` goes to `.agents/skills/protobase-cloud/` and `.claude/skills/protobase-cloud/`: how an app hosted on protobase-cloud deploys from GitHub, how to check that a change went live, and why a deploy failed. `supabase-move` goes beside them: it has an agent work through `supabase-import/report.md` after [`import supabase`](#import-supabase), item by item, until `doctor` and the app's typecheck pass. Each replaces an earlier copy, and refuses to touch a folder of its name that holds another skill. Commit the folders, and run the command again after upgrading the `@protobase` packages. The skills also ship in `node_modules/@protobase/cli/skills`, where the `skills` CLI's `experimental_sync` finds it.

## ERP example

```sh
bun run db:up && bun run --cwd tests/apps/erp db:migrate && bun run --cwd tests/apps/erp db:seed --scale small
bun run --cwd tests/apps/erp protobase scaffold postgres://protobase:protobase@localhost:55432/protobase \
  --yes --ui --exclude public.seed_info
bun run --cwd tests/apps/erp protobase doctor postgres://protobase:protobase@localhost:55432/protobase
```

The ERP keeps Better Auth's users, sessions and signing keys in the `auth` schema of the same database; scaffold leaves that store out on its own, so they are never exposed through the admin API. `--exclude` leaves out the seed's own bookkeeping table.

The integration test (`packages/cli/tests/scaffold/scaffold.integration.test.ts`) scaffolds into a temp folder and is skipped when the database is unreachable.

---
name: protobase
description: Build, check and ship a Protobase admin app on Postgres (data.ts, ui.ts, the protobase CLI), with the guides and reference for this Protobase version. Use it when working in a Protobase project.
---

# Protobase

Protobase is a config-driven admin on an existing Postgres database. `config/index.ts` exports the resources, `config/<resource>/data.ts` describes a table and `ui.ts` its views, `functions/` holds the app's API functions, and `protobase.config.ts` in the project root describes the rest of the app as one object of data (sign-in, jobs, files, the API's settings), whose code Protobase finds by its path, such as `jobs/<name>.ts`. An app ships no code to the browser: the admin app draws every app from its config.

Run the CLI as the project does: `npx protobase <command>`, or `bun run protobase <command>`. These pages describe the Protobase version installed in the project.

## Everyday workflow

1. Run `protobase dev`: one port for the admin app and the API, which runs in a process of its own; changes to config, layouts and functions show without a restart.
2. Change the config (`data.ts`, `ui.ts`, layouts) or the app's code.
3. Database changes go through the project's migrations, never through startup: `protobase migration` writes the migrations a config feature needs, the project applies them with its own migrate script. See [references/reference/cli.md](references/reference/cli.md#migration).

## Before calling a change done

1. Typecheck and test the project with its own scripts (`tsc --noEmit` and the tests).
2. Run `protobase doctor --env DATABASE_URL` after the project's migrations. It checks every resource against the database (tables, columns, types, keys) and every read the API would refuse for lack of an index. Exit code 1 means errors. Fix a refused read with the `create index` it prints, as a migration; never loosen the scan guard. See [references/reference/cli.md](references/reference/cli.md#doctor).
3. Run `protobase build`: it needs no database and must succeed.

## Ship

`protobase build` writes the bundle (`dist/`); the host runs the serve runtime around it, after the project's migrations and with no other writes while they run. Check a bundle locally with `protobase serve dist`. Details: [references/guides/deploy.md](references/guides/deploy.md).

An app hosted on protobase-cloud deploys from a push to its GitHub branch instead: the `protobase-cloud` skill, which `protobase skill install` writes next to this one, covers it.

A project moved from Supabase with `protobase import supabase` has what the import could not convert in `supabase-import/report.md`: the `supabase-move` skill, written next to this one too, finishes it.

## Rules of thumb

- Records live at the framework's standard addresses and API; give a resource another look through its views, layouts or a plugin, not a page with routes of its own.
- A `.filterable()` or `.sortable()` field, a search and an owner column need an index; doctor fails without one.
- Check the `@protobase` package versions before trusting an example: below 1.0 a minor version may change the config.

## When you need more

Guides:

- When setting up or running a project for the first time → read [Getting started](references/getting-started.md)
- When you need to know whether Protobase has a feature, what it is called or how stable it is → read [Features](references/features.md), which links a page per area
- When something outside the app, such as a backend, another app or a script, should use it → read [Integrate](references/integrate.md), which links a page per way in
- When shipping a project as a bundle and running it with the serve runtime → read [Deploy](references/guides/deploy.md)
- When putting an admin on a Postgres database that already exists, from install to the first sign-in → read [Admin over an existing database](references/guides/existing-database.md)
- When turning a table into an admin with fields, views and filters → read [From a table to an admin](references/guides/table-to-admin.md)
- When building a page from layouts and blocks → read [Your first composed page](references/guides/first-composed-page.md)
- When giving customers a page for their plan, cards and invoices → read [A billing page](references/guides/billing-page.md)
- When adding endpoints of your own beside the REST API → read [Your own API functions](references/guides/api-functions.md)
- When writing a server plugin that adds a page and a reader field to any app → read [Your first plugin](references/guides/first-plugin.md)
- When changing colors, corners or font → read [Theming an app](references/guides/theme-an-app.md)
- When showing or editing a field your own way, by a format, choices or a frame element → read [Showing a field your own way](references/guides/field-type.md)
- When drawing the cards of a list from blocks of your own → read [A custom record card](references/guides/record-card.md)
- When an app that had a `protobase.ui.tsx` or loaded client plugins moves to config and server code → read [Moving off client code](references/guides/plugin-build.md)
- When showing another Protobase app's records → read [Showing another app's records](references/guides/remote-resources.md)
- When letting users save a list as Excel or CSV → read [Exporting a list](references/guides/export-a-list.md)
- When importing records from a spreadsheet → read [Importing records from a spreadsheet](references/guides/import-records.md)
- When charting a large events table over months, from an hourly rollup → read [Charts over millions of events](references/guides/event-charts.md)
- When telling users about a change, in the bell and as push on their browsers → read [Send notifications](references/guides/push-notifications.md)
- When sending mail from a person's own Gmail, such as an invoice with its PDF attached → read [Send mail from Gmail](references/guides/send-from-gmail.md)
- When replacing a resource's create form with a page of your own → read [A create page of your own](references/guides/create-page.md)
- When letting each person set a choice of their own, such as which emails they get → read [Add a personal setting](references/guides/personal-setting.md)
- When running the app on iOS or Android → read [A mobile app](references/guides/mobile-app.md)

Reference:

- When writing `protobase.config.ts`, or looking for where a job's, hook's or other piece of the app's code goes → read [Configuring Protobase](references/reference/config.md)
- When an app needs a whole feature, such as team chat, before building resources for it → read [Ready-made modules](references/modules.md)
- When adding or configuring app modules, recording their SQL, or switching to a local copy → read [App modules](references/reference/app-modules.md)
- When setting the app's name, URL, secret, language, time zone or mobile build in the config → read [App options](references/reference/config/app.md)
- When setting `auth` or `authenticate` in the config → read [Sign-in options](references/reference/config/sign-in.md)
- When setting the API's keys, CORS, limits, write hooks, MCP tools or remote resources in the config → read [API options](references/reference/config/api.md)
- When setting the assistant, maps or link schemes in the config → read [Admin app options](references/reference/config/admin-app.md)
- When setting `jobs`, `events`, `history`, `webhooks` or `notifications` in the config → read [Jobs and events options](references/reference/config/jobs-and-events.md)
- When setting `files` in the config → read [Files options](references/reference/config/files.md)
- When defining resources, fields, keys, relations, rollups, formulas, lookups and validation → read [Data config](references/reference/data-config.md)
- When defining views, columns, filters, charts, related records and actions → read [UI config](references/reference/ui-config.md)
- When asking how the packages fit together → read [Architecture](references/reference/architecture.md)
- When calling or changing the REST API, its filters, writes and errors → read [REST API](references/reference/api.md)
- When an app calls it with supabase-js, `from()` and `rpc()` under RLS → read [Supabase client API](references/reference/supabase-rest.md)
- When an app calls `storage` with supabase-js, under the storage policies → read [Supabase Storage API](references/reference/supabase-storage.md)
- When working with file fields and uploads → read [Files](references/reference/files.md)
- When reacting to changes of records → read [Events](references/reference/events.md)
- When delivering events to URLs → read [Webhooks](references/reference/webhooks.md)
- When keeping or showing the changes of records → read [Record history](references/reference/history.md)
- When adding comments to records → read [Record comments](references/reference/comments.md)
- When open pages should refresh as records change → read [Live updates](references/reference/live.md)
- When pages on a record should see who else is there or send each other short-lived events (presence, broadcast) → read [Channels](references/reference/channels.md)
- When the app should hand its realtime connections to a relay, so it can sleep while people stay connected (tickets, channel members, change notices) → read [Realtime relay](references/reference/realtime-relay.md)
- When a backend should follow a resource's changes by cursor, such as to keep a copy in another database, or to learn what serves the relay's live queries → read [Change feed](references/integrate/change-feed.md)
- When an app uses supabase-js Realtime (`postgres_changes` under RLS, broadcast, presence), which pages follow over the relay with `@protobase/client/realtime` → read [Supabase Realtime](references/reference/supabase-realtime.md)
- When filling fields with a model → read [AI fields and actions](references/reference/ai.md)
- When letting people without an account create records → read [Public forms](references/reference/forms.md)
- When running background jobs → read [Jobs](references/reference/jobs.md)
- When a value worked out from other records should stay current by itself, recomputed when what it read changes or a time rule flips → read [Derived values](references/reference/derived.md)
- When an object outside the database, such as a DNS record, a key or a container, should follow a record: made, changed and removed with it, without calls after each save or a sweep → read [Effects](references/reference/effects.md)
- When records should be kept in step with an outside system read over its API, such as the contacts of a CRM → read [Sync](references/reference/sync.md)
- When writing a workflow for the app, over MCP or the REST API, from its trigger to going live → read [Writing workflows](workflows.md)
- When writing or running workflows, their steps and their runs → read [Workflows](references/reference/workflows.md)
- When adding trigger or step types to workflows → read [Workflow plugins](references/reference/workflow-plugins.md)
- When sending email → read [Email](references/reference/email.md)
- When a record needs a file of its own, such as an invoice's PDF served at its address → read [Documents](references/reference/documents.md)
- When making a PDF file in code, such as a quote or a report → read [PDF documents](references/reference/pdf.md)
- When registering users' devices for push notifications → read [Notifications](references/reference/notifications.md)
- When people should set themselves busy, do not disturb or a status text, or see others' beside their names → read [Status](references/reference/status.md)
- When adding audio and video calls, through LiveKit or peer to peer → read [Calls](references/reference/calls.md)
- When setting roles, capabilities and row filters → read [Access](references/reference/access.md)
- When configuring sign-in, tokens and the auth schema → read [Login with Better Auth](references/reference/auth.md)
- When a script or integration calls the app's API as a person with a long-lived token, or turning `auth.personalAccessTokens` on → read [Personal access tokens](references/reference/personal-access-tokens.md)
- When calling the API from a backend or a script with the typed client → read [Client and live UI](references/reference/client.md)
- When writing composed pages in JSX → read [Layouts](references/reference/layouts.md)
- When looking for a built-in layout block and its props → read [Blocks](references/reference/blocks.md)
- When an action asks in a dialog or calls API functions without UI code → read [Dialogs and flows](references/reference/dialogs.md)
- When a block's condition or text must follow a form's, an action's or a read's state, such as a button held until its form is filled → read [Precise re-rendering with Protobase Blocks](references/reference/state.md)
- When an app needs a look or a piece of its own, with no code in the browser: named trees, card and page trees, frames → read [App pieces](references/reference/custom-components.md)
- When drawing a heavy interactive visual of your own, such as a canvas or a remote console, in a sandboxed frame → read [Frame elements](references/reference/frames.md)
- When sharing pieces across apps, run on the server and added to each app's config → read [Plugins](references/reference/plugins.md)
- When writing a server plugin that adds pages, actions, functions, reader fields or shell parts to any app → read [Server plugins](references/reference/server-plugins.md)
- When using resources another Protobase API serves → read [Remote resources](references/reference/remote-resources.md)
- When a signed-in user's page must reach a TCP service only the app's server can reach, such as one on the private network → read [TCP bridges](references/reference/tcp-bridges.md)
- When an app keeps tables its users add in its own database (`userTables`) → read [User tables](references/reference/user-tables.md)
- When setting the app's tokens, colors and fonts → read [Theme](references/reference/theme.md)
- When setting the app's name, icon, home-screen icons or install colours → read [App identity](references/reference/app-identity.md)
- When showing the app's screens in Dutch → read [Languages](references/reference/languages.md)
- When installing the app on a phone or computer, or asking what it does offline → read [Installable app](references/reference/installable-app.md)
- When grouping sidebar entries or listing recent records → read [Sidebar](references/reference/sidebar.md)
- When changing the user menu → read [User menu](references/reference/user-menu.md)
- When adding to the top bar or a banner, the app's own top-bar actions, the sign-in page's options or session facts such as `@session.guest` → read [App shell](references/reference/shell.md)
- When adding tabs along the bottom of a phone → read [Bottom bar](references/reference/bottom-bar.md)
- When configuring the chat beside the admin → read [Assistant](references/reference/assistant.md)
- When letting AI clients read the app's data over MCP, adding MCP tools of the app's own (`mcp/tools.ts`), or building an MCP server of your own → read [MCP](references/reference/mcp.md)
- When looking for a command or its options → read [CLI](references/reference/cli.md)
- When asking how Protobase is versioned and which bundles a runtime runs → read [Versioning](references/reference/versioning.md)
- When looking for an export of `@protobase/schema` → read the [API reference](https://docs.protobase.net/api/schema/)

## Keep this skill current

After upgrading the `@protobase` packages, run `protobase skill install` again so the skill matches the installed version.

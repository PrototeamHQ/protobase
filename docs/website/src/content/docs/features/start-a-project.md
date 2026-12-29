---
title: Start a project
description: Start a new app, or an admin over an existing Postgres database, and keep the config in step with it.
---

- [Try it on Windows](/getting-started/#try-it-on-windows): One line in the Run box or a terminal starts a local Protobase with workflows on and a sample workflow, with nothing installed, and one folder to delete afterwards.
- [Project starter](/getting-started/#start-an-app): `npm create protobase` (also `bun create` and `pnpm create`) starts a new app from the scratch, automations (workflows on), ERP, property portal or real estate preset, with a PostgreSQL of its own for development, or with `--docker` one in Docker, and prints the next steps. The example presets include an `AGENTS.md` with rules for coding agents.
- [Generate an app from modules](/reference/app-modules/#generate-an-app): Call `generateApp` with a name and a list of modules to get the project files or write them to a directory. An empty list makes a scratch app.
- [The project's own PostgreSQL](/reference/cli/#the-projects-own-postgresql): Without a `DATABASE_URL`, `protobase dev` runs a PostgreSQL 18 of the project's own, its data in `.protobase/postgres`, downloaded once and stopped with dev, and the other commands use it too.
- [Start on an existing database](/getting-started/#on-an-existing-database): `npm create protobase <database-url>` makes a project on a Postgres database you already have and asks which of its tables become resources, only reading the database.
- [Example apps](/getting-started/#run-the-erp-example): Seeded example apps on Postgres: an ERP, real estate property management and a public property portal.
- [One config](/reference/config/): The whole app is one object of data in `protobase.config.ts`, typed with `defineConfig`, with a sensible default for every key.
- [Code found by path](/reference/config/#where-the-code-is): The config names jobs, hooks and providers, and Protobase finds their code by its path, such as `jobs/<name>.ts`.
- [JSON config](/reference/config/#the-same-config-as-json): The same config works as `protobase.config.json`, with values from the environment written as `$env`, and a JSON Schema that checks it in the editor.
- [App options](/reference/config/app/): The app's name, public URL, secret, language, time zone, install colours and mobile build, each with its type, default and environment variable.
- [Sign-in options](/reference/config/sign-in/): Every key of `auth` and `authenticate`, from roles and organizations to sign-in providers and tokens of an auth server elsewhere.
- [API options](/reference/config/api/): The REST API's path, keys, CORS, access defaults, query limits, error reporting, write hooks and MCP tools.
- [Admin app options](/reference/config/admin-app/): The assistant, the maps and the link schemes the admin app takes.
- [Jobs and events options](/reference/config/jobs-and-events/): Each job's retries, timeout and schedule, and the settings of events, history, webhooks and notifications.
- [Files options](/reference/config/files/): The file providers, retention, signing, the Storage API and the image library.
- [Scaffold from a database](/reference/cli/#scaffold): Reads your Postgres tables and writes the data config for them, with field types, keys, relations, enums, soft delete, tenants and search filled in, and with `--ui` a first view of each.
- [Safe re-scaffolding](/reference/cli/#re-running): Running scaffold again adds only the columns that are not declared yet and leaves your own config code as it is.
- [Schema drift report](/reference/cli/#drift-report): After each scaffold, lists declared fields whose column is gone, whose type changed or whose enum values differ, with a suggested fix.
- [Doctor](/reference/cli/#doctor): Checks every resource and view against the database, the ones Protobase adds such as webhook subscriptions included, with the reads that lack an index, and prints the fix for each problem. It then runs the server's startup checks, such as the triggers of resources with events, so a project it passes starts. With `--without-database` it checks what the config and the migrations alone tell, such as relations, sorts and those triggers, and lists the checks it skipped.
- [Config validation](/reference/config/#checking-the-config): Lists unknown settings and invalid values together in Doctor, with the path to each problem and suggestions for misspelled settings. The command that builds or runs the app checks its config too.
- [Apps without resources](/reference/config/app/#resources): An app with no resources on purpose, such as one that only signs people in, says so with `resources: 'none'`, so doctor accepts it while still catching an app that lost its resources by mistake.
- [Admin without a view](/guides/table-to-admin/#1-the-table-as-it-is): A table with an empty view already gives a working admin with every column, sorting, paging, a record page and a New button.
- [Agent skills](/reference/cli/#skill): `protobase skill install` writes agent skills that match the installed version into the project, for the coding agents that work on it.
- [Docs as Markdown](/getting-started/#docs-as-markdown): Every docs page is also Markdown at its address plus `.md`, for coding agents and chat assistants.
- [llms.txt](/getting-started/#docs-as-markdown): The docs site serves `/llms.txt`, which links every page's Markdown, and the protobase agent skill at `/skills/protobase/SKILL.md`, for chat assistants.

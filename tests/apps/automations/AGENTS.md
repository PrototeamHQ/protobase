# Working on this app

A Protobase app: each resource's data config in `config/<name>/data.ts` and its screens in `config/<name>/ui.ts`, all
exported from `config/index.ts`, over a Postgres database. Reference: https://docs.protobase.net. It starts with
workflows on (`workflows: {}` in `protobase.config.ts`, https://docs.protobase.net/reference/workflows/) and no
resources: the first change adds its first tables and resources.

## Database changes

- Every schema change is a new migration file in `db/migrations/`, numbered after the last one (`013_customers.sql`).
  Never edit or remove a migration that exists: it has already run on the live database.
- New steps of Protobase's built-in schemas, such as the jobs schema, are not written into `db/migrations/`:
  `protobase.snapshot.json` records them, and `db:migrate` applies them. The auth schema's steps are still written there
  as the next `NNN_auth.sql`, and the files an earlier Protobase wrote stay and apply in their order with the others.
  After upgrading Protobase or changing what the config turns on, run `bun run protobase migration` and commit what it
  writes.
- Expand only, where possible: add tables, columns and indexes, and keep what the running app still reads. Rename or
  drop only when asked to, once nothing uses it.

## Never touch

- `auth/` and the `auth` schema: sign-in and accounts.
- `.github/workflows/`.

## Scripts

The platform runs `db:migrate` (Protobase's own schema steps included), `typecheck` and `test`, with their settings in
the environment: keep them working. Run `typecheck` and `test` before you finish.

`bun run dev` serves the app locally. Nobody can sign in until a user exists in the database it points at: its startup
message prints the exact command while there are none, `bun run protobase users create you@example.com
--generate-password`. A database with users already, such as the hosted one, needs a new email for a local user.

# Working on this app

A Protobase app: each resource's data config in `config/<name>/data.ts` and its screens in `config/<name>/ui.ts`, all
exported from `config/index.ts`, over a Postgres database. Reference: https://docs.protobase.net.

Contacts, products, stock, quotes, orders, invoices and staff come from modules in `protobase.config.ts`. Add to them with `extendResource()`, as
`config/orders/sales.ts` does, or copy one into the app with `protobase module eject`.

## Database changes

- Every schema change is a new migration file in `db/migrations/`, numbered after the last one (`025_returns.sql`).
  Never edit or remove a migration that exists: it has already run on the live database.
- New steps of Protobase's own schema, such as the auth schema's, are not written into `db/migrations/`:
  `protobase.snapshot.json` records them, and `db:migrate` applies them. After upgrading Protobase or changing what
  the config turns on, run `bun run protobase migration` and commit what it writes.
- Expand only, where possible: add tables, columns and indexes, and keep what the running app still reads. Rename or
  drop only when asked to, once nothing uses it.
- A new table gets `organization_id integer not null references core.organizations (id)` and `.tenant(...)`, like the
  others: people work in one organization at a time, and see only its rows (`auth/auth.ts`).

## Never touch

- `auth/` and the `auth` schema: sign-in and accounts.
- `.github/workflows/`.

## Scripts

The platform runs `db:migrate` (Protobase's own schema steps included), `typecheck` and `test`, with their settings in
the environment: keep them working. Run `typecheck` and `test` before you finish. `db:seed:base` loads organization 1 (in the auth schema too) and its default tax rate,
and `db:seed` the sample data, replacing everything in the app's tables.

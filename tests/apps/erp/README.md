# ERP example database

Contacts, products, stock, quotes, orders, invoices and staff come from the official [modules](https://docs.protobase.net/modules/), listed in `protobase.config.ts`. `config/` and `db/migrations/` hold what this app adds: its organizations and users, the old payroll table, and columns of its own on orders, stock moves and locations.

A real Postgres 18 database for the sample ERP: seven schemas, seeded deterministically with Dutch, German and English companies, EUR prices and three years of history (up to 2026-10-06).

## Start

```sh
bun run db:up                                    # repository root: docker compose up, waits until healthy; creates .env from .env.example
bun run --cwd tests/apps/erp db:migrate
bun run --cwd tests/apps/erp db:seed --scale small       # small | medium | large
bun run --cwd tests/apps/erp test                        # the unit tests next to the config and the seed
```

Other scripts: `db:seed:base` (organization 1 with its default tax rate, named with `--name`: what an app made from the ERP preset starts with), `db:reset` (drop, migrate, seed small), `typecheck`. `bun run db:down` in the repository root stops the container; the `pgdata` volume stays, remove it with `docker compose down -v`. The database tests are the repository's `bun run test:integration`.

Connection string (port 55432 avoids a local Postgres on 5432):

```
postgres://protobase:protobase@localhost:55432/protobase
```

Scripts read `DATABASE_URL` from the environment or from the git-ignored `.env` next to `package.json` (a copy of `.env.example`), and fall back to the string above, but for `db:migrate` and `db:reset`, whose `protobase migrate` needs it set, such as with `cp .env.example .env`.

## Tables

| Schema | Tables |
| --- | --- |
| `core` | `organizations`, `users`, and from the modules `countries` (key: ISO code), `currencies`, `tax_rates`, `number_series` |
| `crm` | `companies` (trigram index on `name`), `people`, `tags`, `company_tags` (join table with `added_by`, `added_at`) |
| `catalog` | `categories` (`parent_id` tree with `position`), `products` (bigint identity, `jsonb attributes`, soft delete via `deleted_at`) |
| `sales` | `quotes`, `orders` and `invoices` (enum `invoice_status`), each with its lines: `quote_lines`, `order_lines` and `invoice_lines` (`position`, generated `line_total`); `quote_options`, the options of a quote, which the seed leaves empty |
| `stock` | `warehouses`, `locations` (with the ERP's `ltree path`), `stock_moves` (with the ERP's `unit_cost`), `stock_levels` (kept in step with the moves by triggers) |
| `inventory` | The ERP's stock from before it took the stock module, in tables of the same names. Nothing reads or fills them any more |
| `hr` | `employees`, and the ERP's own `"EMP_MASTER"` (legacy, uppercase columns) with the same people |

Every table has `organization_id` except `countries`, `currencies` and `organizations` itself: text in the modules' tables, an integer reference to `core.organizations` in the ERP's own. The seed creates two organizations (70/30 split of the volumes) so tenant isolation can be tested.

Seed consistency: the subtotal of a quote, order or invoice equals the sum of its lines; every fifth order came from a quote; `stock_levels` equals the sum of `stock_moves` per product and location and never goes negative. Invoices exist for shipped and delivered orders.

## Scales

| Scale | Companies | Orders | Stock moves | Products | Seed time (Apple silicon, local Docker) |
| --- | --- | --- | --- | --- | --- |
| small | 200 | 2,000 | 20,000 | 200 | about 1 s |
| medium | 20,000 | 200,000 | 1,000,000 | 2,000 | about 50 s (660 MB) |
| large | 20,000 | 200,000 | 10,000,000 | 2,000 | not timed since foreign keys are checked (2.8 GB) |

`db:seed` truncates everything first, so it can be re-run or used to switch scale. The loader streams `COPY`, drops secondary indexes during the load and rebuilds them afterwards, switches the tables' own triggers off while it writes the totals they compute, then resets identity sequences and runs `ANALYZE` so `pg_stats` is populated. Foreign keys are checked throughout: the role an app gets may not skip them. The scale last seeded is recorded in `public.seed_info`.

## Layout

- `db/migrations/NNN_name.sql`: plain SQL, applied in order and recorded in `migrations.applied` by `protobase migrate` (`bun run db:migrate`).
- `seed/`: `world.ts` allocates ids per organization, `builders/` rebuild a company, product or order from its ordinal alone, `steps/` stream one module each. `base.ts` is the base seed.
- `AGENTS.md`: the rules for the assistant that changes an app made from this example, which is also the ERP preset (`packages/presets`; the preset leaves this README out).
- `tests/postgres/erp-seed.test.ts` (in the repository root, in the Postgres suite): checks the medium seed's counts, invoice totals, stock levels, composite keys and `pg_stats`.

## Login

`bun run --cwd tests/apps/erp db:migrate` also creates Better Auth's tables in the `auth` schema of the ERP database, from `protobase.snapshot.json`; `bun run --cwd tests/apps/erp serve` (or `protobase dev`) then needs `PROTOBASE_SECRET` in `.env` and serves real sign-in. See [Login with Better Auth](https://docs.protobase.net/reference/auth/). There is no passwordless mode: create the first admin, owner of the ERP's organization, with `protobase users create <email> --organization erp --org-role owner`, and mint a bearer token for curl with `protobase token <email>`.

The ERP has [organizations](https://docs.protobase.net/reference/auth/#organizations) on (`auth/auth.ts`): the seed writes its organizations to the auth schema too, under the ids its records use, and the first user owns them. Everyone else joins one with an organization role and app roles, by invitation in the app or on the host:

```sh
protobase users create sanne@example.com --organization rijnland --org-role admin --app-roles manager
protobase organizations add-member nordlicht sanne@example.com --app-roles sales
protobase organizations list
```

A new organization takes the next id of `core.organizations` and gets its row there (`onCreated`). A new user takes the next id of `core.users` (`generateUserId`), which orders name as their owner, and gets their row there when they first join an organization (`db/migrations/019_auth_users.sql`), so `sales` sees and changes the orders they own; the ERP's own `role` column stays empty for them, since their roles live in the auth schema.

## Serve and deploy

The ERP has no server code of its own: `protobase.config.ts` exports the config, `auth` and `authenticate`, and protobase serves it.

```sh
bun run --cwd tests/apps/erp serve    # protobase build, then protobase serve dist on port 8787 (PORT): the UI and the API, from source
```

For a deployment, ship the bundle folder: the host serves its `public/` and runs its config module with the serve runtime under Bun:

```sh
bun run --cwd tests/apps/erp build    # tests/apps/erp/dist/: the config module, the app in public/, and protobase.bundle.json
bun run build:serve           # dist/protobase-serve.js at the repository root, the runtime
bun --no-install /opt/protobase/protobase-serve.js /app/protobase.config.js
```

The host passes `DATABASE_URL`, `PORT`, `REQUEST_LOG` (`true` logs every request), and for password reset `PROTOBASE_SMTP_URL` and `PROTOBASE_MAIL_FROM`; the ERP itself reads `PROTOBASE_SECRET`, `PROTOBASE_URL`, and `PROTOBASE_TRUSTED_ORIGINS`. Run `db:migrate` against the database before the first start. The bundle's shape and the runtime's lifecycle are in the [CLI reference](https://docs.protobase.net/reference/cli/#build).

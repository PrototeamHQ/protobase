---
title: Admin over an existing database
description: Put an admin on a Postgres database you already have, in six steps, from install to signing in, with every file sign-in needs.
---

You have a Postgres database and want an admin over its tables, without moving the data. This guide goes from an empty folder to signing in to that admin. It takes about fifteen minutes and needs Node 22.12 or later.

`npm create protobase <database-url>` does steps 1, 2 and 4 in one go, in a new project, and writes the migration of step 5 for its `bun run db:migrate` to apply: see [On an existing database](/getting-started/#on-an-existing-database). This guide takes each step by hand, in a folder of your own.

Protobase never changes your tables. Sign-in is the one thing it adds to the database: an `auth` schema with its own tables for users, sessions and signing keys. `protobase migration` writes them as a SQL file that `protobase migrate` applies with your own migrations, and the app never changes the schema while it runs.

## 1. Install

In a new folder, next to the database's own code or anywhere else:

```sh
npm install @protobase/cli @protobase/config @protobase/schema @protobase/layout @protobase/server @protobase/ui pg kysely
```

Then a `.env` beside it, which every `protobase` command reads:

```sh
DATABASE_URL=postgres://user:password@localhost:5432/shop
# The app's secret, which signs session cookies: generate your own with openssl rand -base64 32
PROTOBASE_SECRET=
```

Keep `.env` out of version control.

## 2. Scaffold the config

```sh
npx protobase scaffold --ui
```

It reads the tables, read-only, and writes `config/<resource>/data.ts` and `ui.ts` for each one, and `config/index.ts`. In a terminal it asks about each column: press Enter to accept one, `l` to accept it and every one after it. `--yes` accepts them all without asking, and `--dry-run` shows the files without writing them. A table without a primary key, or a unique index on columns that are never null, is skipped with a warning, and so is a view. What it infers is in the [CLI reference](/reference/cli/#scaffold).

## 3. Check it

```sh
npx protobase doctor
```

It checks the config against the database: each table and column exists, each type fits, and an index serves every filter and sort the admin makes. Each error names the index to add, such as `create index on "public"."orders" ("total");`. Add those with your own migrations, or drop the `.filterable()` or `.sortable()` that needs it.

## 4. Add sign-in

Sign-in is on by default: it takes the app's address and secret from `PROTOBASE_URL` and `PROTOBASE_SECRET` in `.env`, and keeps users, sessions and signing keys in an `auth` schema of their own, next to your tables. `protobase.config.ts` says the rest; the resources in `config/` are found by that path:

```ts
import { defineConfig } from '@protobase/config'

export default defineConfig({
  auth: { roles: ['admin'] },
  // Everyone works in tenant 1.
  authenticate: { tenant: 1 },
})
```

The [config reference](/reference/config/) has every key, and the [auth reference](/reference/auth/) the rest of sign-in: emailed codes, passkeys, two-factor, roles, and a users table the database already has.

## 5. Write and apply the auth tables

```sh
npx protobase migration
```

It compares the database with what sign-in needs and writes `db/migrations/<number>_auth.sql`, numbered after the last file there (`001_auth.sql` in an empty folder): the `auth` schema and its tables. It only adds; it never drops or changes your tables. It also records in `protobase.snapshot.json` the built-in schemas the config needs, such as the one the sign-in limits count in. Read the file.

`protobase migrate` applies each file in `db/migrations` that its record, `migrations.applied`, does not list, so a file of your own there that another migration tool already applied would run again. Record each such file as applied first, by its name. The first `migrate` copies an earlier Protobase's record from `public.schema_migrations` only into a `migrations.applied` it makes itself, so these statements copy it too when they make it:

```sql
create schema if not exists migrations;
do $$ begin
  if to_regclass('migrations.applied') is null then
    create table migrations.applied (name text primary key, applied_at timestamptz not null default now());
    if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'schema_migrations' and column_name in ('name', 'applied_at')) = 2 then
      insert into migrations.applied (name, applied_at) select name, applied_at from public.schema_migrations;
    end if;
  end if;
end $$;
insert into migrations.applied (name) values ('<file name>.sql') on conflict do nothing;
```

Then read what applying the file and the built-in schemas' steps would do:

```sh
npx protobase migrate --plan   # prints the SQL, applying nothing
```

The plan prints `<number>_auth.sql` but not the built-in schemas' steps, which follow it and are found only once it is applied. To read those too before they reach the production database, apply only the file on a copy of it, with `COPY_URL` naming the copy, and once that succeeds record it as applied there with the statements above, and plan there:

```sh
psql "$COPY_URL" -v ON_ERROR_STOP=1 -1 -f db/migrations/<number>_auth.sql
npx protobase migrate --plan --env COPY_URL
```

When the plan lists `<number>_auth.after.sql` as unfinished, run it and mark it complete, then plan again, with `<id>` from the first line of `<number>_auth.sql`, `-- protobase:id <id>`:

```sh
psql "$COPY_URL" -v ON_ERROR_STOP=1 -f db/migrations/<number>_auth.after.sql &&
  psql "$COPY_URL" -c "update migrations.history set completed_at = now() where id = '<id>'"
```

When it fails, make a new copy rather than running it again: unlike `migrate`, `psql` does not drop an index a failed concurrent build left invalid, so a second run stops on that index's name, or, with `if not exists`, leaves it invalid and marks it complete.

Once the plan reads right, apply them to the database:

```sh
npx protobase migrate
```

It applies the file with any migrations of your own in `db/migrations/`, and the built-in schemas' steps the snapshot records after it, in [transactional batches](/guides/deploy/#the-record-of-migrations), and records them in the `migrations` schema; a batch that commits stays when a later one fails.

After a Protobase upgrade, run `npx protobase migration` again: it writes only what the new version adds to the auth tables, as the next file, and records the rest in the snapshot, and the next `protobase migrate` applies both.

## 6. Create the first admin and sign in

```sh
npx protobase users create you@example.com --generate-password
npx protobase dev
```

The first user is always an admin. The password is printed once. `protobase dev` serves the admin and its API at the address it prints, `http://localhost:<port>` on a port the project keeps (`--port` changes it); sign in there with that email and password.

## Running scaffold again

When the database gets a new table or column, run `npx protobase scaffold --ui` again. It adds only what is new, and leaves your edits as they are. It leaves out the `auth` schema of step 5 on its own, and says so, as the sign-in tables are no admin pages. It also reports drift: a declared field whose column has gone, or whose type no longer fits.

## Next

- [From a table to an admin](/guides/table-to-admin/): names, columns, filters and record pages for the resources you scaffolded.
- [Deploy](/guides/deploy/): build the app and run it on your own server.

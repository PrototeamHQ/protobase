---
title: Supabase client API
description: The PostgREST-compatible /api/sb/rest/v1 that supabase-js's from() and rpc() call, once supabaseApi turns it on, under the tables' RLS policies and the functions it lists.
---

An app that turns on its Supabase-compatible API serves `/api/sb/rest/v1`, the API that supabase-js's `from()` and `rpc()` call. An app moved from Supabase keeps its data calls: point the client at the app's `/api/sb` and give it the publishable key.

```ts
import { createClient } from '@supabase/supabase-js'

const supabase = createClient('https://my-app.example.com/api/sb', 'sb_publishable_...')
const { data, error } = await supabase.from('todos').select('id, title').eq('done', false).order('id')
```

## Turning it on

The API is off until `supabaseApi` in `protobase.config.ts` turns it on. API keys alone, in the config or the environment, do not.

```ts
export default defineConfig({
  supabaseApi: { rpc: ['take_inventory_items'] },
})
```

- `supabaseApi: true` serves everything under `/api/sb`: this API, [Realtime](/reference/supabase-realtime/), [Storage](/reference/supabase-storage/), [Auth](/reference/auth/#supabase-js-and-supabasessr) and the [functions](/guides/api-functions/#functions-moved-from-supabase) with `supabase: true`. Its `rpc()` calls no function.
- `supabaseApi: { rpc: [...] }` serves the same, and `rpc()` may call the functions of the `public` schema named there. See [Functions](#functions).

While it is off, every request under `/api/sb` answers `404` and names the setting, in the shape its client reads: here PostgREST's `{ code: 'PGRST125', message, hint }`, with the setting in `hint`. A function with `supabase: true` stops the app at start, since nothing would answer for it. [`protobase import supabase`](/reference/cli/#import-supabase) turns the API on, and lists in `rpc` the functions the Supabase project let `anon` or `authenticated` execute.

## Keys and roles

The keys are [`apiKeys`](/reference/config/api/#apikeys) in `protobase.config.ts`, `{ publishable_key, secret_key }`, or else `PROTOBASE_PUBLISHABLE_KEY` and `PROTOBASE_SECRET_KEY`. Without either, or with `apiKeys: false`, `/api/sb/rest/v1`, `/api/sb/realtime/v1` and `/api/sb/storage/v1` answer `404` and name the keys. Each request sends a key in the `apikey` header, and runs in one transaction as:

| The request sends | It runs as |
| --- | --- |
| the publishable key | `anon` |
| either key and a user's access token from [`/api/sb/auth/v1`](/reference/auth/#supabase-js-and-supabasessr) | `authenticated` |
| the secret key | the app's own role, which owns the tables |

The transaction sets the role with `SET LOCAL ROLE` and the token's claims in `request.jwt.claims` and `request.jwt.claim.sub`, so Supabase's `auth.uid()`, `auth.role()` and `auth.jwt()` work, and the tables' RLS policies decide what the request may read and write. The `role` claim is the database role, as on Supabase, never the user's roles in the app. The database needs the `anon` and `authenticated` roles, and the app's role must be allowed to `SET ROLE` to them.

`/api/sb/rest/v1` serves the tables the app declares as resources, in the `public` schema, under their table names. Any other table is `404`, and so is a table of the auth store, such as its sessions, memberships, invitations and personal access tokens, under the names the app gives them, even when a resource is over it.

## Security model

Only the database guards this API: the grants of `anon` and `authenticated` and the tables' RLS policies. A request with the secret key runs as the app's own role, which owns the tables, so neither limits it: an owner passes RLS unless a table sets `force row level security`, and a superuser or a role with `bypassrls` passes it even then. Keep the secret key on servers. The resources' access rules (`.access(...)`) and the app's roles do not apply here, and Protobase grants `anon` and `authenticated` nothing and turns on no RLS of its own. A table needs its own grants and policies: one `anon` and `authenticated` hold no privilege on refuses them, and one they hold a privilege on without RLS lets them read and write every row. What they hold counts their grants by name, those to `PUBLIC`, which every role has, and those to roles they are members of: check a table with `has_table_privilege('anon', 'public.<table>', 'select, insert, update, delete')`, true when they hold any of them, not only its grants to them by name, and its columns with `has_any_column_privilege('anon', 'public.<table>', 'select, insert, update')`, since a grant on a column, such as `grant select (email) on public.accounts to anon`, lets them read or write that column while `has_table_privilege` says no. Turn on RLS on every table they hold a privilege on, on the table or on any of its columns.

A view runs as its owner, so the RLS of the tables it reads limits it only by what its owner may read: a view of tables its owner owns shows `anon` and `authenticated` every row, unless a table sets `force row level security`, and a view whose owner is a superuser or has `bypassrls` shows them every row even then. On Postgres 15 and later, create a view they may read `with (security_invoker = true)`: it then reads as the caller, who needs the grants on its tables, and their policies apply. That holds for each view on its own: an invoker view over an ordinary one still shows what the inner view's owner may read, so check every view in the chain and make the inner ones `security_invoker` too. Otherwise grant them only a view they may read in full.

## Functions

`rpc()` calls only the functions of the `public` schema that `supabaseApi.rpc` names, by name, every overload of each. Any other name answers `404` `PGRST202`, as a function that does not exist, without asking the database whether one does.

A named function still runs as the caller's role, so that role needs `EXECUTE` on it, by a grant to it or to a role it is a member of:

```sql
grant execute on function public.take_inventory_items(integer) to authenticated;
```

Postgres gives `PUBLIC`, and so `anon` and `authenticated`, `EXECUTE` on every new function. With the API on, the `function_privileges` [schema module](/reference/cli/#migration), which `protobase migration` records and `protobase migrate` applies, takes it away: it revokes `EXECUTE` from `PUBLIC` on the functions and procedures of the `public` schema the app's role owns, and from the app's role's default privileges, so no function it makes later is executable by `PUBLIC` through them. A default the app's role added for the `public` schema alone, which Postgres adds to the global one, goes too; one it added for another schema stays, so a function it makes there later is executable by `PUBLIC`: list them with `select defaclnamespace::regnamespace, defaclacl from pg_default_acl where defaclrole = current_user::regrole and defaclobjtype = 'f'`, and revoke one with `alter default privileges in schema <name> revoke execute on functions from public;`. A function the app's role owns keeps it for that role; another role calls one only when it holds `EXECUTE`, by a grant to it or to a role it is a member of, and so do the functions an RLS policy, a view, a column default or another function calls as `anon` or `authenticated`, which `rpc` need not list. The module is never undone: turning the API off keeps the grants as they are.

The module changes only the role `protobase migrate` connects as, which must be the role that owns the app's functions: run as a superuser or another role, it takes `EXECUTE` from `PUBLIC` on none of the app's functions, so a listed one answers `anon` as well as `authenticated`; check them then with the query below and revoke it yourself. Unlisted names stay unreachable either way. A function another role owns, or makes later, such as one a superuser creates in a migration run as itself, keeps that role's privileges and default privileges, which give `PUBLIC` `EXECUTE` unless that role revoked them. Listed in `rpc`, such a function answers `anon` as well as `authenticated`. Make the app's functions as the app's role, or check one with `has_function_privilege('anon', 'public.<name>(<argument types>)', 'execute')`.

A `security definer` function runs as its owner, past the tables' RLS: name one in `rpc` only for what anyone it is granted to may do, and give it its own `search_path`.

The functions of extensions the framework installs into `public`, such as pg_trgm's, lose `PUBLIC`'s `EXECUTE` only when the app's role owns them, and `rpc()` reaches none of them unless `supabaseApi.rpc` names it.

<gap>Extensions the framework installs, such as pg_trgm, cannot live outside the `public` schema because installing them into a schema of their own is not implemented.</gap>

## What it understands

- Filters: `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `match`, `imatch`, `in`, `is`, `isdistinct`, `fts`, `plfts`, `phfts`, `wfts` with a language, `cs`, `cd`, `ov`, `sl`, `sr`, `nxr`, `nxl`, `adj`, `any` and `all` modifiers, `not.`, and `or`, `and`, `not.or` and `not.and` trees, on columns and JSON paths (`meta->>kind`).
- `select` with columns, aliases (`key:id`), casts (`priority::text`) and JSON paths.
- Embedded rows of related tables, through their foreign keys: `select('*, author:profiles(name), comments(*)')`. A many-to-one or one-to-one embed is an object or `null`, a one-to-many one an array. A hint picks the foreign key when several relate the tables, by its name or column (`profiles!sender_id(name)`), and `!inner` keeps only the rows with a related row. Filters, `order`, `limit` and `offset` take the embed's name or alias as a prefix (`comments.likes=gte.2`, `comments.order=id.desc`), as supabase-js's `referencedTable` option sends them. The embedded tables' RLS policies apply too. Only tables `/api/sb/rest/v1` serves are embedded.
- `order`, `limit`, `offset` and the `Range` header. A read returns at most 1000 rows, Supabase's default.
- `Prefer: count=exact|planned|estimated`, with the count in `Content-Range` and `206` for part of the rows.
- `Prefer: return=minimal|representation`, `resolution=merge-duplicates|ignore-duplicates`, `missing=default`, and `on_conflict` and `columns`.
- `.single()` and `.maybeSingle()`, through `Accept: application/vnd.pgrst.object+json`.
- `rpc/<function>` by POST and by GET, which runs read-only, for the [functions](#functions) `supabaseApi.rpc` names. A function returning rows takes `select`, filters, `order`, a range and a count.

Not yet:

- <gap>`/api/sb/rest/v1` does not support many-to-many embeds through a junction table yet.</gap>
- <gap>`/api/sb/rest/v1` does not support spreads (`...profiles(name)`) yet.</gap>
- <gap>`/api/sb/rest/v1` does not support computed relationships yet.</gap>
- <gap>`/api/sb/rest/v1` does not support embeds in a function's rows yet.</gap>
- <gap>`/api/sb/rest/v1` does not support ordering by an embedded column yet.</gap>
- <gap>`/api/sb/rest/v1` does not support CSV yet.</gap>
- <gap>`/api/sb/rest/v1` does not support schemas other than `public` yet.</gap>
- <gap>`/api/sb/rest/v1` does not support aggregates yet.</gap>
- <gap>`/api/sb/rest/v1` does not support `tx=rollback` yet.</gap>

## Live tokens

A read of a table, `GET /api/sb/rest/v1/<table>`, gives a [live token](/reference/live/#live-tokens) of its rows on request: with RFC 7240 `Prefer: live`, the answer has `Preference-Applied: live` and the token in `Protobase-Live`, which a page joins a live query of the app's [relay](/reference/realtime-relay/) with. The read and the token share one REPEATABLE READ snapshot, so the token's changes start where the rows end. The app gives tokens only with the relay, whose ticket key seals them.

The token carries the rows the caller's role may select, as the table's row security decides them, written as conditions on the row: the read policies for `SELECT` or `ALL` that apply to the role or a role whose privileges it inherits, permissive ones joined by `OR` and restrictive ones by `AND`, and the read's filters, `eq`, `neq`, `lt`, `lte`, `gt`, `gte`, `in` and `is`, with `not.`, `and` and `or`. Its fields are the columns the role may select. A policy follows when it compares the row's columns with constants and the caller's own values: a literal, `auth.uid()`, `auth.role()`, `auth.email()`, `auth.jwt()` and its `->` and `->>` paths, `current_setting('request.jwt.claim...')`, and `(select auth.uid())` and the like, which are evaluated once, as the caller, when the token is made. `owner_id = auth.uid()`, `org_id = (auth.jwt() ->> 'org_id')::uuid`, `is_public and deleted_at is null`, `status in ('published', 'archived')` and `auth.uid() in (sender_id, receiver_id)` all follow. A table without row security gives every row the role may select.

Once it read the table, the answer also has `Protobase-Live-Columns`, JSON of the table's `key`, its key's columns, and `columns`, the type of each column the caller's role may select as the catalog names it, such as `{ "key": ["id"], "columns": { "id": "int8", "title": "text" } }`: the change stream sends values as Postgres writes them as text, which a client types with it, and a client that reads a table again in place of a token tells its rows apart by the key.

A caller gets a token for the publishable key alone, as a visitor, or for a person's access token, bound to the sign-in session it names. The secret key gets none, as it is no one's.

Without a token, the answer says why in `Protobase-Live-Unavailable`, as JSON: the `table`, the `policy` and its `class` or `filter: true`, the `reason` and a `hint` on how to write it so it follows. A page reads such a table again instead, unless it says `ended: true`: the access token's sign-in session ended, and nothing follows the table for it.

- **A policy that reads other rows** (class B), such as `org_id in (select org_id from members where user_id = auth.uid())`, `exists (...)` or a function of the app's, such as `is_member(org_id)`: a token holds conditions on the row alone, and those rows change without the table's. Put what it reads in a claim of the access token and compare the row with it, or send the table's changes to a private channel with `realtime.broadcast_changes()`.
- **A policy with no form in the change stream** (class C), such as `published_at <= now()`, `title like 'public:%'`, `data ->> 'kind' = 'a'`, two columns compared, a column under a cast, an order on text, or a comparison of a `real` column or of text under a nondeterministic collation, such as a case-insensitive one: keep the value in a stored generated column, or a column a job sets, and compare that.
- **A filter with no form**, such as `like`, `ilike`, a JSON path, `gt` on text, or any comparison of a `real` column or of text under a nondeterministic collation.

<gap>A table whose read policies read other rows cannot give a live token because resolving them into the token, which then goes stale while the rows they read change, is not implemented.</gap>

## Scan guard

As on the [REST API](/reference/api/#safety), a filter or a sort reads only columns an index serves: a btree index for comparisons, `in`, `is` and sorts, a pg_trgm index for patterns and regular expressions, a GIN index for text search and `cs`, `cd` and `ov` (or GiST), and a GiST index for the range operators. A JSON path needs an index on that expression. An embed's filters and order are judged on the embedded table, and so are the columns it joins on, so a one-to-many embed needs an index on the foreign key's columns. Any other read is `400` with code `expensive-query` and the statement that adds the index as its `hint`. Functions are not judged.

## Encrypted fields

The column of an [encrypted field](/reference/data-config/#encrypted-fields) holds ciphertext, which this API can neither write nor compare. A read returns it as stored. Writing the column, an `on_conflict` on it, a filter, sort or embed join on it, and, on a table with encrypted fields, a write that changes a row's key or tenant are `400` with code `encrypted-column`, writing nothing, whichever resource over the table declares the field. A view this API serves cannot be checked, so it must not show an encrypted column. Write such fields and reveal them through the [REST API](/reference/api/).

## Picked records

A relation with [`.picks()`](/reference/access/#picks-by-role) takes only the records the person's role lets them pick, which this API cannot ask. Writing its column is `400` with code `picked-column`, writing nothing, whichever resource over the table declares the relation. Reads are unchanged. Write such fields through the [REST API](/reference/api/).

## Errors

Errors come back as PostgREST sends them, `{ code, details, hint, message }`. A database error keeps its Postgres code, message, detail and hint, with PostgREST's status: an RLS refusal (`42501`) is `401` for `anon` and `403` for others, a duplicate (`23505`) `409`, a function that writes called by GET (`25006`) `405`. `.single()` on no or several rows is `406` `PGRST116`, an unknown table `404` `PGRST205`, an unknown function or one `supabaseApi.rpc` does not name `404` `PGRST202`, an embed without a relationship `400` `PGRST200` and one with several `300` `PGRST201`, and a missing or wrong key or token `401` `PGRST301`.

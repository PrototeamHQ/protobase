---
title: REST API
description: The REST API that @protobase/server generates, with its routes, access, filters, writes, batches and errors.
---

`@protobase/server` turns resource definitions into a Hono app that follows Google's API design conventions ([AIP-131 to 136](https://google.aip.dev/131), [158](https://google.aip.dev/158), [160](https://google.aip.dev/160)). It uses Web APIs only and runs on Node, Bun and Workers; `protobase dev` and `serve` serve it on Node or Bun.

`protobase dev` and `serve` build it from the project: the resources of `config/`, the functions of `functions/`, sign-in from `auth`, and the API's settings from the top-level keys of [`protobase.config.ts`](/reference/config/), such as `statementTimeoutMs` and `scanGuard`. An app that embeds the server calls `await createAdmin(...)` with the same settings in `options`. The call loads the server, runs the startup checks and returns the admin. A failed check rejects the promise.

```ts
import { createAdmin, jwtAuthenticator } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import { blockingForeignKeys } from '@protobase/server/internal/migrations'
import * as config from './config'

const { resources, views } = configExports(config) // splits a config's index.ts exports
const admin = await createAdmin({
  resources,
  views,                                            // optional, served by /meta
  db,                                               // Kysely<any> on Postgres
  authenticate: jwtAuthenticator({ jwksUrl, issuer }), // required: no development mode; anonymous only with that role
  functions,                                        // optional: your own endpoints at /api/functions/<name>, see /guides/api-functions/
  foreignKeys: await blockingForeignKeys(db),       // optional, read once at start: what keeps records from being deleted, for /meta
  options: { statementTimeoutMs: 1_000, scanGuard: { mode: 'reject' } },
})
```

Run the ERP example with `bun run --cwd tests/apps/erp serve` (port 8787, Better Auth login, the user's active [organization](/reference/auth/#organizations) as tenant; `REQUEST_LOG=true` logs requests). Interactive reference: `/api/docs`; like `/api/openapi.json` it needs a bearer token, because the document lists what the caller may see and do. Every route answers `401` without a valid token; get one with `protobase token you@example.com`. A project whose roles define [`anonymous`](/reference/access/#anonymous-access) serves the resources API to requests without a token as that role.

## Routes

`/api/v1/*` is resources only, so a table may be called `meta` or `docs`. The system endpoints (`/api/meta`, `/api/openapi.json`, `/api/docs`), the app's own [API functions](/guides/api-functions/) (`/api/functions/<name>`), [file downloads](/reference/files/#downloads) (`/api/files/<provider>/<path>`), [public forms](/reference/forms/#routes) (`/api/forms/<name>`) and login (`/api/auth/*`) live beside it; the parent of `apiPath` (default `/api/v1`) is where the system endpoints go.

Under `/api/v1`:

| Route | |
| --- | --- |
| `GET /{resource}` | list: `filter`, `order_by`, `page_size` (50, max 500), `page_token`, `fields`, `labels`, `photos`, `photos_order_by`, `count=exact`, `estimate=false`, [`can`](/reference/access/#picks-by-role), [`limit_per`](#first-rows-per-value), [`etag=false`](#writes) |
| `POST /{resource}:search` | same parameters as a JSON body (`fields` and `labels` arrays), for long filters |
| `GET /{parent}/{key}/{resource}` | the list of `resource` that belongs to one record, see [Lists under a record](#lists-under-a-record) |
| `GET /{resource}/{key}` | one record, with `ETag`; composite keys are `part,part`, each part percent-encoded |
| `POST /{resource}` | create, `201` with `Location` and `ETag` |
| `PATCH /{resource}/{key}` | partial update, `If-Match` required |
| `DELETE /{resource}/{key}` | soft delete when the resource has one ([AIP-135](https://google.aip.dev/135)); `If-Match` optional |
| `POST /{resource}:upload?field=&name=` | one file for a [file field](/reference/files/#uploading), as the raw body or one multipart file part; `201 { value, file, derived, corrected? }`, where `value` is the ticket a write sends as the field's value; `413` over the field's `maxSize`, `415` for a type it does not take |
| `POST /{resource}/{key}:reveal` | `{ "field": "iban" }` gives `{ field, value }` of one [sensitive field](#sensitive-fields-and-audit), with `Cache-Control: no-store`, and publishes an audit event |
| `GET /{resource}/{key}:history` | the record's changes, newest first, for a resource with [history](/reference/history/): `page_size` (20, max 100), `page_token`, `transaction`; see [Record history](#record-history) |
| `GET /{resource}/{key}:sync`, `POST /{resource}/{key}:settle` | the record's changes that the outside system does not have yet, and choosing whose value stays, for a resource with a [sync](/reference/sync/#what-waits-for-a-person) |
| `GET`, `POST /{resource}/{key}:comments`, `GET /{resource}/{key}:mentionable?q=` | the record's comments, newest first, adding one, and whom it may mention, for a resource with [comments](/reference/comments/); see [Record comments](#record-comments) |
| `POST /{resource}/{key}:generate` | `{ "action": "<name>" }` runs an [AI action](/reference/ai/#ai-actions) of the caller's view: the model writes its field, with the ETag the record was read with, and it answers the record as an update does |
| `POST /{resource}/{key}:undelete` | restores a soft-deleted record ([AIP-164](https://google.aip.dev/164)); `If-Match` optional; `409` when not deleted, `400` on hard-delete resources |
| `POST /api/v1:batchWrite` | many writes in one transaction, see [Batch writes](#batch-writes) |
| `GET /{resource}:facets?field=&filter=&limit=&label=` | `{ field, facets: [{ value, count }] }`, the `limit` most frequent values (100 by default, at most 1,000), never all of them; with `label`, a relation's facets carry the related record's name as `label`, as in [Related names](#related-names) |
| `GET /{resource}:aggregate?group_by=&sum=&average=&maximum=&filter=` | `{ group_by, groups: [{ value, count, sum }] }`: the records the whole filter finds, per value of `group_by`, each with its count and, with `sum`, `average` or `maximum` (one of them), that of a numeric field, `null` when no record of the group has one. Values come largest first, the first `limit` (100 by default, at most 1,000), with `label` as in `:facets`. A date or timestamp `group_by` is bucketed like `:series` instead (`granularity` `minute`, `5_minutes`, `15_minutes` or `hour` to `year`, `range` or `from` and `to`, `time_zone`), empty buckets included, and each `value` is the bucket's start; the response adds `granularity` and `time_zone`. With `split_by` (a filterable field of values), a date `group_by` also splits each bucket: the response adds `split_by` and `splits` (the `split_limit` largest values over the range, 8 by default and at most 100, ranked by the sum, else by count; `split_label` names a relation's values), and each group lists its `splits` with their count and sum, average or maximum. Unlike `:facets`, the filter's terms on `group_by` apply too, so the groups add up to what the filter finds. A values `group_by` takes [`limit_per=<field>:<n>`](#first-rows-per-value): the first `n` groups per value of `field`, each with that value as `per`, by `per`, with `limit` capping all groups together; a date `group_by` refuses it |
| `GET /{resource}:series?field=&range=&granularity=&time_zone=&filter=` | `range` is `1h`, `24h`, `7d`, `30d`, `90d`, `1y`, `all`, or `from` and `to` (ISO); `granularity` `minute`, `5_minutes`, `15_minutes`, `hour`, `day` (the default), `week` or `month`. Buckets of minutes start on the clock's multiples of them |
| `GET /{resource}:histogram?field=&buckets=&filter=` | equal-width buckets of a numeric field |
| `POST /{resource}:batchAggregates` | `{ facets: [...], histograms: [...], series: [...] }`, each a list of reads with the parameters of `:facets`, `:histogram` and `:series` (at most 100 of each), answered with lists of what those methods answer, in the same order. Reads that filter the same rows, a facet's own terms left out, share their scans of the table: one for the bounds of every histogram, and one per four facets, histograms of several buckets and series. Each keeps its method's access, scan guard and labels, and a read that fails fails the request. A list page sends its filters' counts and its chart this way |
| `GET /{resource}:map?latitude=&longitude=&zoom=&filter=&order_by=&fields=&labels=&photos=&photos_order_by=` | the records in a map's view, the bounding box being in `filter` (`lat >= 51.9 AND lat <= 52.1 AND lng >= 4.2 AND lng <= 4.5`), as `{ items, buckets, total_size }`; see [Maps](#maps) |
| `GET /{resource}:seek?position=&order_by=&filter=&page_size=&fields=&labels=&photos=&photos_order_by=` | the page at a row position (scrollbar jumps), with `next_page_token` and `prev_page_token`; same items as a list |
| `GET /api/meta` | resource, view and page models (fields carry `default`: `{ value }` or `{ db: true }`) and the caller's `permissions`; the `ETag` hashes both, so it differs per user; `If-None-Match` gives `304` |
| `POST /api/files:cleanup` | runs the [scheduled file deletes](/reference/files/#deleting-files) that are due, for an admin; `{ deleted, kept }` |
| `GET /api/openapi.json`, `GET /api/docs` | OpenAPI 3.1 for the caller (only the resources, fields, operations and [functions](/guides/api-functions/#in-the-api-reference) their roles allow), and the Scalar reference |

Every response carries `X-Meta-Version`, the hash of the models, the Protobase version and the caller's roles; a client that sees it change (a model edit, an upgrade, a role change) refetches `/meta`.

`show_deleted=true` on list, `:search` (body) and get also returns soft-deleted records (soft-delete resources only, `400` otherwise).

A list returns `{ items, next_page_token, total_size_estimate }`, the estimate being the planner's, which reads no rows. `count=exact` adds `total_size`, counted through the indexes but no further than 10,000 matches: above that `total_size` is left out and the estimate stands. `estimate=false` (`true`, the default, keeps it; any other value is a `400`) leaves `total_size_estimate` out and asks the planner for nothing, which saves planning the list's filter a second time on every read that shows no total, such as a live one. `next_page_token` is `""` on the last page, and a token only continues the `filter` and `order_by` it came from: with others the request fails with `400 invalid-cursor`. Items use field names, dates as ISO 8601 text, 64-bit integers and decimals as strings.

### First rows per value

<gap>A list with `limit_per` cannot continue on a next page because paging per value is not implemented.</gap> It takes no `page_token`.

`limit_per=<field>:<n>` keeps, for each value of `field` among the records the filter finds, the first `n` records in the list's `order_by`, such as the latest three comments of each task on a page in one read:

```
GET /api/v1/comments?filter=related(task_id, tasks.id, (state = "open"), "created_at desc", 20)&order_by=created_at desc&limit_per=task_id:3
```

- `field` is a filterable field that is not JSON, `n` a whole number from 1 to 500. The items come per value of `field`, in its order, and in `order_by` within each value; records whose `field` is null are left out. `page_size` caps the items over all values together.
- The records are read as any list reads them, under the caller's tenant, access and filter, a [`related()`](#filtering-through-related-records) term included, so only the values that filter keeps appear. `total_size_estimate` and `total_size` count what the filter finds, not what `limit_per` keeps.
- `next_page_token` is always `""`. `limit_per` with a `page_token` or on `:seek` is a `400` `invalid-parameter` that names the conflict.
- The [scan guard](#safety) needs a btree index on `field` with the first field of `order_by` under it, such as `create index on comments (task_id, created_at)`.
- On [`:aggregate`](#routes), `limit_per` groups by `field` as well as `group_by` and keeps, for each value of `field`, the first `n` groups in the aggregate's order; each group carries that value as `per`.

### Record history

`GET /{resource}/{key}:history` answers `{ items, next_page_token }` for a resource with `.history()`, and `404` for one without. It needs what a get needs, a soft-deleted record included. Each item is `{ id, at, operation, changed, before?, after?, actor, via?, database_role }`: `before` and `after` hold only the fields the caller may read, never a sensitive or file field, `changed` names the changed fields the caller may read, and an update of only other fields is left out. `actor` is `{ id, name? }` for a write through the API, the name when the project's Better Auth knows the user, the source for a change a [sync](/reference/sync/) brought, such as `{ id: 'sync:crm', name: 'CRM' }`, or the person who made it there when they are known here, and `null` otherwise; `via` is what wrote for them, such as `sync:crm` for that change; `database_role` is the role that wrote. `transaction` gives only the change that transaction made, as a [link to a change](/reference/history/#linking-to-one-change) names it. See [Record history](/reference/history/).

### Record comments

For a resource with `.comments()`, and `404` for one without; each needs what a get needs. `GET /{resource}/{key}:comments` answers `{ items, next_page_token }`, newest first, a soft-deleted record included, with `page_size` (20, max 100) and `page_token`. Each item is `{ id, created_at, body, author, mentions }`, where `author` and each of `mentions` is `{ id, name? }`, the name when the project's Better Auth knows the user. `POST` with `{ "body": "...", "mentions": ["<user id>"] }` adds the caller's comment to a record that is not deleted and answers `201` with it: `body` is trimmed, `mentions` names at most 20 users, the caller dropped, and each is emailed. `GET /{resource}/{key}:mentionable?q=` answers `{ items: [{ id, name }] }`: at most 8 users whose name contains `q`, by name, who may read the record, without the caller. Its problems: `403 comment-needs-user` to a caller who is not signed in, on the `POST` and on `:mentionable`; `400 invalid-comment` for an empty body or one over 10,000 characters; `400 invalid-mention` for a mention of someone who may not read the record, which keeps nothing. See [Record comments](/reference/comments/).

### Related names

A list holds a relation as the key of the record it points at. `labels` names those records in the same answer: `labels=place_id.name,agency_id.name` on a list, `:search`, `:seek` or `:map` adds `labels: { "place_id": { "12": "Amsterdam" }, "agency_id": { ... } }`, the `name` of each place and agency the page's items point at, by key as text. Each entry is a relation among the returned fields, to a resource with a single-field key, and the field of that resource that names its records, neither a file nor JSON; anything else is a `400`. The related records are read as the caller lists that resource, in one query per relation: its tenant, row filter, soft delete and readable fields apply. A record they cannot list, or whose field they cannot read, is not in `labels`, and neither is an empty name, so it goes by its key; a field they cannot read or that does not exist answers the same, so `labels` never tells it exists.

### Card photos

A list can bring each record's first photos in the same answer, as a cards display's [`photos`](/reference/ui-config/#card-photos) shows them: `photos=listing_photos.listing_id.photo&photos_order_by=position` on a list, `:search`, `:seek` or `:map` adds `photos: { "12": [{ "uri": "public:…", "url": "…", "placeholder": "…" }, …] }`, the `photo` files of the first ten records of `listing_photos` whose relation `listing_id` points at each item, by its key as text, in `photos_order_by` order (their primary key breaking ties). An item without photos is not in `photos`. The entry names a resource, its relation to the listed one and its file field; a malformed entry, or `photos_order_by` without it, is a `400`.

The photos are read as the caller lists that resource, in one query for the whole page: its tenant, row filter, soft delete and readable fields apply, each file comes as that resource's list returns it, with its placeholder when the caller may read that field, and the [scan guard](#safety) checks the lookup like a list. A caller who cannot list the resource, or read and use the relation, the file field or the sorted fields, gets `photos: {}`, as they would for a resource or field that does not exist, so `photos` never tells it exists; so does a list of a resource with a composite key.

### Maps

`:map` answers a map of a resource's records at their position, two filterable number fields in decimal degrees (`latitude` and `longitude` name them) and MapLibre's `zoom`, a whole number from 0 to 22. The map's bounding box is part of the AIP-160 `filter`, with the list's own filter: `(rooms >= 3) AND lat >= 51.9 AND lat <= 52.1 AND lng >= 4.2 AND lng <= 4.5`, or `(lng >= 170 OR lng <= -170)` across the antimeridian. When up to 200 records match, or from zoom 16 on, `items` holds them (at most 200, in `order_by` order) as a list returns them, and `buckets` is empty. Otherwise `buckets` counts them per cell of a grid about 64 pixels across at the zoom, square on a Web Mercator map and fixed as it pans, the fullest 1,000 cells, each as `{ count, latitude, longitude, bounds: { south, west, north, east } }`: the records' mean position and the bounds around them, which a map zooms to when the bucket is chosen. `items` is then empty, and records without a position are in no bucket. `total_size` counts the matches either way, up to 10,000 when `items` holds them, as `count=exact` does, the planner's estimate above that. Postgres counts and groups the records, so an index on the position serves the bounding box.

## Access

Access is resolved once per request and resource ([`resolveAccess`](/api/schema/functions/resolveaccess/), see [Login with Better Auth](/reference/auth/) for roles and capabilities), and everything downstream uses the result:

- **Operations**: a denied operation is `403`; a resource the caller can do nothing with does not exist for them (`404` everywhere, absent from `/meta` and the OpenAPI document).
- **Readable fields**: the caller works with a restricted model that has only the fields they may read. `filter`, `order_by`, `fields`, `search(...)`, `:facets`, `:aggregate`, `:histogram`, `:series`, `:batchAggregates`, `:map`, `:seek` and `:search` bodies are checked against it, so a hidden field is refused exactly like an unknown one (same status, same message and hint, nothing that says it exists). List, get, create, update and delete responses contain readable fields only, and queries select only those columns.
- **Sensitive fields** are readable fields that no response carries and no request may name, except `:reveal`; they can be written. See [Sensitive fields and audit](#sensitive-fields-and-audit).
- **Writable fields**: only fields the caller may write and read are accepted, and [write-only](/reference/access/#write-only-fields) ones; any other is `400`, worded as unknown (hidden) or read-only.
- **Row filters**: a rule that returns a filter (`.own`, `.team`) narrows every read (list, get, aggregates) and the rows a write may target; the database applies it, so it may use columns the caller cannot see. A row outside it is a `404`.
- **Parents**: a resource declared with `.parent(fk, 'read')` narrows every read to the rows whose parent the caller reads under the parent's own access, a row outside being a `404` (see [Records that belong to another](/reference/access/#records-that-belong-to-another)).
- **Record-level rules** (a rule that needs the record, such as `status != 'locked'`) run in the write transaction with the stored record; a filter they return is checked in the database against the row as written, and a miss rolls the write back with `403`.
- **`.own` on create**: when the create rule is limited to rows, the owner field is set to the caller unless given, and a row owned by someone else is refused with `403`.
- **Seeking**: `:seek` resolves a row position to a page on the server, inside the caller's tenant, row filter and filter. No anchor value, column statistic or boundary token is ever returned (table-wide statistics include rows the caller may not see), only the page and the tokens of its own rows.
- **ETags**: with a read-only `version` or `updated_at` column the ETag is a hash of that column's exact text, so it never shows a hidden value yet moves on every change; `.etagFrom((r) => r.updated_at)` on a resource names the column, for a `version` that counts something else. Without one it is a hash of the fields the caller may read, sensitive ones excluded: a change to a field they cannot read, or to a sensitive field, does not change their ETag.
- **Errors** never contain values of fields the caller cannot read; database errors leave out constraint and column names.

The roles (the `roles` export of `config/roles.ts`, from `defineRoles`) make an operation without an explicit rule need the matching capability (`orders.update`), and limits each role to the [fields and rows](/reference/access/#capabilities) its capabilities list; `defaultAccess: 'allow' | 'deny'` in the config overrides the capability check. Without either, operations without a rule are allowed (single-admin projects).

### Record permissions

Get responses carry `permissions: { update, delete, fields }`, where `fields` maps each readable field to `edit` or `read` for this record (hidden fields are not listed). List items carry `permissions: { update, delete }` too, decided in the database in one extra query per page; turn it off for a resource with `rowPermissions: { except: ['resource'] }` in the config (or `false` for all). They only inform the UI: every write is checked again. A resource cannot have a field named `permissions` or `etag`.

### `/meta` and OpenAPI per caller

`/meta` returns, per caller: the resources they can do anything with as restricted models (hidden fields absent, `readOnly` unless writable, [write-only](/reference/access/#write-only-fields) fields marked `writeOnly`), the view for their roles ([`pickView`](/api/schema/functions/pickview/)) with every reference to a hidden field removed (columns, sort, search, filters, layout, chart, title, search result) and the [related sections](/reference/ui-config/#related-records) they cannot use, `permissions[resource]` as `{ read, create, update, delete, conditional }`, `deleteBlockers[resource]` for a resource they may delete whose rows the database's foreign keys keep while other rows point at them, as `{ pointing: [{ resource, field }], unseen? }`, the resources and filterable relation fields they list those records with, and `unseen` when a key points at it from records they cannot list that way, with `maxBatchOperations`, how many operations one batch write takes (the foreign keys are read once as the server starts, which stops when it cannot read them, and `/meta` only trims them per caller), the [user menu](/reference/user-menu/) as `userMenu` and the [bottom bar](/reference/bottom-bar/) of their active role as `bottomBar`, each without the resources and pages they cannot see, the [app shell](/reference/shell/) as `shell`, its trees pruned as pages are and only the actions whose `when` holds for them, what their session says of them as `reader`, with their [session facts](/reference/shell/#session-facts) as `reader.facts`, and the [composed pages](/reference/layouts/#access) as `pages`, each without the elements that name what they cannot see or do, and, for a caller with the `admin` or `ai` role, the [assistant](/reference/assistant/#who-sees-it) backend as `assistant: { url }` when the app has one, and, for a caller with the `admin` role, the [runtime updates](/reference/versioning/#runtime-updates) endpoint as `runtime: { url }` when the app has one, and, for everyone, the style of the record page's [maps](/reference/ui-config/#maps) as `maps: { style }` when the app has one, the [language](/reference/languages/) of its screens as `locale` when it sets one, and the Protobase version the server runs as `protobaseVersion`, and, on a [read replica](/reference/cli/#read-replicas), how its replication stands as `replica`. When that version changes under an open page, the admin app keeps what the page shows, stops reading `/meta`, and offers to reload the page, asking first while a form holds unsaved changes or a save is under way. `conditional` lists the operations allowed only for some records (a row filter or a record-level rule decides). A view's sidebar group ([`nav.recent`](/reference/sidebar/#recent-records)) is dropped when it uses a field they cannot read. The ETag hashes all of it, so it differs per user and per roles. The OpenAPI document is generated the same way: record and body schemas have only the readable and writable fields, and methods the caller may not use are left out, as are the [functions](/guides/api-functions/#in-the-api-reference) they may not call. Its `servers` are relative to the document (`v1` for the resources, `.` for the system endpoints and functions), and `/api/docs` loads `openapi.json` beside it, so both are right on any host and under any prefix the API is reached at.

## Sensitive fields and audit

A field declared [`.sensitive()`](/reference/data-config/#sensitive-fields) is in `/meta` (marked `sensitive: true`), in record `permissions.fields` and in create and update bodies, but in no list, get, `:search`, `:seek`, write or batch response, and `filter`, `order_by`, `fields` and the aggregates refuse it like an unknown field. `POST /{resource}/{key}:reveal` with `{ "field": "<name>" }` returns one record's value. It needs read access to the record and the field: another tenant's record, a row outside the caller's row filter or a key that does not exist is a `404`, a field the caller cannot read or that is not sensitive a `400`. An [encrypted field](/reference/data-config/#encrypted-fields)'s reveal decrypts its value, and an empty one reveals `null`; a value that does not decrypt is a `500` reported to the operator, without an audit event. An update that changes the key of a record with encrypted fields is a `400` `key-change-unsupported`.

A field with [`.strongSignIn()`](/reference/data-config/#recent-strong-sign-in) is a `403` `strong-sign-in-required`, whose problem carries `minutes`, until the caller's sign-in proved a passkey or a second step that recently, or, for an account with neither, an [emailed confirmation code](/reference/auth/#emailed-confirmation-code). The same request reveals a resource's [computed reveals](/reference/data-config/#computed-reveals) by name, whose value the server makes when asked.

Before answering, the server publishes an audit event to the app's audit queue, and when publishing fails the reveal fails (`500`), so no value leaves without its event. The event never holds the value:

```ts
type AuditEvent = {
  type: 'field.revealed'
  at: string                                  // ISO 8601
  actor?: { id: string | number; roles: string[] } // absent when a job read the value
  reader?: { job: string } | { function: string }  // who read it with decryptField; absent for a reveal
  tenant?: string | number                    // the caller's organization (the record's for decryptField), for tenant-scoped resources
  resource: string
  recordKey: string                           // as in the record's URL
  field: string
  origin: { userAgent?: string; forwardedFor?: string } // from the request headers
}
```

A job or API function that reads an encrypted field with [`decryptField`](/reference/data-config/#reading-in-jobs-and-functions) publishes the same event, with `reader` set and, for a job, no `actor` or `origin` headers.

With [organizations](/reference/auth/#organizations), someone with a global role switching into an organization they are not a member of publishes `{ type: 'organization.entered', at, actor, organization, origin }` first, where `actor.roles` are their global roles; a failed publish refuses the switch. `AuditEvent` is the union of the two.

### Audit events

The queue is an `AuditQueue`, `{ publish(event): Promise<void> }`, the default export of the project's `audit/queue.ts`. The default, `consoleAuditQueue()`, prints each event to the console as one `[audit] {...}` JSON line and keeps nothing; a queue that stores or forwards events replaces it there.

## Filters

`filter` and `order_by` are AIP-160 and AIP-132 text, checked against the model (filterable and sortable fields only). Functions: `in(field, v, ...)`, `search("text")` and bare words (every word, ignoring case, anywhere inside one of the resource's search fields, so `port` finds "Portfolio"; `%`, `_` and `\` are literal; a [`digitsEnd`](/reference/data-config/#resource) field matches only the end of its digits), `similar(field, "text")`, `regex(field, "pattern")`, `isNull(field)`, `now()` with offsets such as `now() - 7d`, and [`related(field, resource.key, (filter), "order_by", limit, "page_token")`](#filtering-through-related-records). A filter is capped at 10,000 characters in a query string and 200,000 in a `:search` body. A proxy in front of the API can refuse a long URL sooner with a `431`, counting the headers too: Protobase Cloud refused about 8,000 characters. So send a long filter to `:search`, as `client.list` does when its query string passes 4,000 characters.

### Filtering by the person reading

`@user.id` and `@user.organization_id` compare a field with what the caller's session says, and `in(field, @user.roles)` keeps the records whose field holds one of their roles:

```text
tasks          assignee_id = @user.id AND state != "done"
announcements  in(audience, @user.roles)
```

- The server fills them in from the session before it checks the filter, so one link, `/tasks?filter=assignee_id = @user.id`, lists each reader's own tasks, and no request can set them to someone else's.
- A visitor has no `@user.id`, a request outside an organization no `@user.organization_id`, and a comparison with either holds for no record, `!=` too, as a comparison with a missing value does. `in(field, @user.roles)` with no roles holds for none.
- The field is compared as with a written value, so it needs `.filterable()` and an index, which the [scan guard](#safety) and [`protobase doctor`](/reference/cli/#doctor) ask for as for any other filter.
- They work in every list-style read, a `related()` subfilter included, and so in a view's opening filter, a related section's filter and a block's `filter`, which the config checks as the field compared with some value. Any other name, such as `@user.email`, `@user.roles` compared with `=`, or `@user.id` as one of `in()`'s values, is a `400` `invalid-filter`.
- They only choose what the reader sees: the [access rules](/reference/access/) still decide what they may read.

### Filtering through related records

`related(field, resource.key, (subfilter))` keeps the records whose `field` holds the `key` of a record of `resource` that meets the subfilter, in one read, so a client never reads the keys first and sends them back:

```text
task_claims   related(task_id, objective_tasks.task_id, (objective_id = 40)) AND claimed_at >= now() - 7d
tasks         related(id, objective_tasks.task_id, (objective_id = 40)) AND state != "done"
preconditions related(task_id, tasks.id, (state != "done" AND related(id, objective_tasks.task_id, (objective_id = 40))))
```

It works in a view's opening filter and its sidebar's recent records, in the `filter` of a [page's blocks](/reference/layouts/#data), and in the `filter` of a list, `:search`, `:seek`, `:facets`, `:aggregate`, `:series`, `:histogram` and `:map`, in `/api/v1` and in MCP's `list_records` and `count_records`, and `where.related('task_id', 'objective_tasks', 'task_id', where.eq('objective_id', 40))` builds it in code.

- `field` is a filterable field of the resource read, and `key` one of `resource`. Both point at one resource: each is a relation to it, or its own single key, or `key` is a JSON list of its keys. A null `field` does not match.
- `NOT related(...)` keeps the other records instead, those whose `field` is null included: `NOT related(id, task_dependencies.task_id, (type = "blocked-by"))` lists the tasks nothing blocks.
- It is a term, or one `NOT` before it, ANDed at the top of the filter or of a subfilter. `OR` and a `NOT` around a group refuse it, as does anything else that takes a filter: access rules, role filters, events, subscriptions, workflow conditions and page conditions.
- A filter holds at most 3 terms, those in subfilters included, and nests at most 2 levels.
- It may do only what the caller could do in two steps, listing `resource` with the subfilter and then filtering with `in(field, ...)`: the [access](/reference/access/#related-records-in-filters) rules apply to both sides, and a resource the caller cannot list answers as one that does not exist.
- The [scan guard](#safety) judges both tables. Besides `field` and the subfilter's columns, `key` needs a btree index under what the subfilter pins, and the first field of `order_by` needs one as in a list of `resource`. A JSON list of keys needs no index of its own: it is only read from the records the indexed subfilter and order already chose, and is never filtered or sorted on.
- A [list across organizations](/reference/access/#lists-across-organizations) with a term reads every organization, each with the term [as the caller reads it there](/reference/access/#related-records-in-filters). A term with a `limit` names one page of one list, so with one the list and the term read the session's own organization alone. For a role that [reads every organization](/reference/access/#reading-every-organization), a term reads the open organization for its records and every one for the others', and only the open one when the role is not granted the term's resource that way.

After the subfilter it can take the `order_by`, `limit` and `page_token` of a list of `resource`, each needing the one before it, so a child read keeps to the children of exactly the records one page of that list shows:

```text
task_claims   related(task_id, tasks.id, (state != "done"), "created_at desc", 20)
task_claims   related(task_id, tasks.id, (state != "done"), "created_at desc", 20, "<next_page_token>")
tasks         related(id, tasks.waits, (state != "done"), "created_at desc", 20)
```

- `order_by` is the list's AIP-132 text, `""` for its default order; `limit` is its `page_size`, a whole number from 1, capped at 500 as a page is; `page_token` is a `next_page_token` of the list of `resource` with the same subfilter and order, and with any other it is a `400` `invalid-cursor`. The subfilter is optional here too: `related(task_id, tasks.id, "created_at desc", 20)`.
- `where.related(..., filter, { orderBy: 'created_at desc', limit: 20, pageToken })` builds it in code.
- A JSON `key`, such as a task's `waits`, lists keys of the resource `field` points at: a record matches when its `field` is in the list of any record the term reads. A null, empty or non-list value adds no keys, and neither does an item that is no valid key, such as `"x"` among integer keys. It needs Postgres 16 or later, which tells a valid key from one that is not (`pg_input_is_valid`).

### Lists under a record

`GET /{parent}/{key}/{resource}` is the list of `resource` that belongs to one record, with the same parameters as its own list: `/objectives/40/tasks?filter=state != "done"`. The other list methods work too: `/objectives/40/tasks:facets`, `POST /objectives/40/tasks:search` and the rest. It is a filter the path spells out, and a record keeps its one address, `/tasks/7`.

- A relation of `resource` to `parent` leads there without a declaration: `/tasks/7/task_claims` keeps to `task_id = 7`, also in a `:facets` on `task_id`.
- A link resource that declares its two relations with [`.links()`](/reference/data-config/#resource) joins them: `/objectives/40/tasks` reads as `related(id, objective_tasks.task_id, (objective_id = 40))`, the other side `/tasks/7/objectives`, and a resource a further step away, `/objectives/40/task_claims`, as `related(task_id, objective_tasks.task_id, (objective_id = 40))`.
- The caller's own `filter` stands beside it, with its own [limits](#filtering-through-related-records); a `:facets` on the relation stays inside the record.
- Where nothing leads there the answer is a `404`. Where several ways do, such as `task_dependencies` with its two relations to `tasks`, it is a `400` `ambiguous-parent` that names them, and a [`related()`](#filtering-through-related-records) filter says which. Links count only when the caller can list them.
- The parent is read as the caller would read it first: one in another tenant, soft-deleted, outside their row filter or refused by a rule that reads the record answers the same `404` as one that does not exist. A resource they do nothing with answers as one that does not exist. A list of a resource they may not list answers as that list does.
- A composite key has no list under it.

MCP's `list_records` and `count_records` take the same as `belongs_to: { "resource": "objectives", "key": 40 }`, beside `filter`.

## Writes

Create, update and delete share one pipeline (`write-pipeline.ts`):

1. the caller is authenticated and, for tenant-scoped resources, has a tenant (`403` otherwise);
2. unknown fields, read-only fields and the tenant column in the body are refused, each value is validated by its field's zod schema (an empty string for a text field without `.optional()` counts as missing: `required`, or its default on a create), then the resource's `.validate()` rules run (`400` with `errors: [{ field, code, message }]`); what needs the network is checked before the transaction opens, such as the address of a [webhook subscription](/reference/webhooks/)'s URL;
3. the write's transactions run with `SET LOCAL statement_timeout`; another tenant's key, or a soft-deleted row, is a `404`. A write whose checks [read the stored record](#safety) locks nothing: a read-only transaction reads the record, the checks decide, then a second transaction writes it only if its ETag is still the one it read. Another write that changed the record in between makes it a `412` when it was sent with an ETag, otherwise a `409` `changed-while-writing`: read the record again and retry. A write that keeps an interactive transaction locks the row with `FOR UPDATE`, and waits for such another write instead;
4. on PATCH and DELETE, `If-Match` is compared with the ETag as soon as the row is read (`428` when missing on PATCH, `412` when stale), so a PATCH that reads first answers it before the body's checks of step 2, while one sent in [one round trip](#safety) checks the body first and compares `If-Match` in its write; then the resource's [`.prepare()`](/reference/data-config/#preparing-a-record) hooks fill in or rewrite a create's or update's values (`422` with the field named when one refuses), then the access rule runs;
5. the write, then `writeHooks` inside the same transaction (a hook that throws rolls the write back). Audit logging and the admin store plug in here. A hook does database work only, through the transaction it is given: while it waits on anything else, such as an HTTP call, the transaction stays open with the row locked, and on Protobase Cloud the database ends a transaction left idle for a second. Work that waits belongs in a [job](/reference/jobs/) the hook enqueues;
6. once it commits, the files it took out of its rows are scheduled for deletion (see [Deleting files](/reference/files/#deleting-files)), so the transaction never waits on the storage.

**ETag**: the `version` or `updated_at` column when the resource has a read-only one (bumped on every update, so no trigger is needed; the ETag keeps the column's full microsecond text), otherwise a hash of the exposed fields. It is computed from the row itself, so lists need no extra query.

**`etag` property**: every record in a get, list, `:search`, create or update response carries its current version as `etag` (the value of the `ETag` header, [AIP-154](https://google.aip.dev/154)), so a grid row can be updated or deleted without a get. It survives `fields` selection. `etag=false` on a list, `:search` or `:seek` (`true`, the default, keeps it; any other value is a `400`) leaves it out of every item, so a list that only shows records reads only its `fields` from the database, where a resource without a version column otherwise reads every field it may read to hash its ETags. A resource cannot have a field named `etag` (startup error); a body containing `etag` is a `400` that points at `If-Match`.

**If-Match** is required on PATCH (`428` without it). On DELETE it is optional: without it the current version is deleted. When sent it must match, otherwise `412`; `*` matches whatever the current version is (RFC 9110).

**Prefer**: create and update return the record by default; `Prefer: return=minimal` returns no body (`201`/`204`). Delete returns `204`, or the record with `Prefer: return=representation`.

The rules behind these steps are described under [Access](#access).

## Batch writes

`POST /api/v1:batchWrite` takes `{ ops: [...] }`, at most [`maxBatchOperations`](/reference/config/api/#maxbatchoperations) (1000 by default), run in order inside ONE transaction, so check constraints and triggers see one consistent state. Each operation goes through the same write pipeline as a single write (validation, access with row filters and record-level rules, tenant, ETags, hooks), access is checked per operation, and the operations may span resources.

| `op` | fields |
| --- | --- |
| `create` | `resource`, `data`, `ref?` |
| `update` | `resource`, `key`, `etag` (required, `*` allowed), `data` |
| `delete` | `resource`, `key`, `etag?` |
| `reorder` | `resource`, `field`, `keys` (in final order), `start` (optional, 1 by default), `etags` (per key text) |
| `move` | `resource`, `field`, `key`, `after` (a key or `null`), `before?` (a key or `null`), `filter?` |

- **Keys** are the URL text (`a,b` when composite), a number, a list of parts, or a reference.
- **`$ref`**: `ref: 'invoice'` on a create names the record; later operations use `{ "$ref": "invoice" }` as a key, a key part, or a value in `data` (it stands for that record's key, or with `{ "$ref": "invoice", "field": "number" }` a readable field's value). A ref must come after its create.
- **`reorder`** sets `field` to `start`, `start` + 1, ... in the order of `keys`, so a long list sends only the stretch that moved, and writes only the records whose value changes, each as an ordinary update (so each needs its `etags` entry, and hooks see each). To work with a non-deferrable unique index such as `(invoice_id, position)`, the changing records are first moved out of the range in use, in the same transaction and without touching their ETags: above the highest value of the column, or, when a check constraint refuses that (checked with a savepoint), below the lowest one. Then they get their final values, which collide with nothing. The field must be an integer the caller may write; the keys must all exist and be visible to the caller. When it is the resource's [position with `after`](/reference/ui-config/#ranked-after-what-they-depend-on), a reorder that puts a record at or above a record it depends on, or one of those at or below it, fails with `409` and the type `ranks-above-dependency`, naming both keys in `record` and `dependsOn`; pairs out of order before it do not count.
- **`move`** puts the record `key` just after `after`, or first when it is `null`, in the list `filter` reads (as a list's `filter` does) ordered by `field`. It is anchored to that place rather than to ETags: it saves while the record after `after` there, leaving out the moved one, is still `before` (`null`: none), whatever else changed in the list or in the records, and fails with `412` otherwise, so the caller reads the list again. Leave `before` out when the caller did not load the record after `after`; then only `after` is checked. The server reads the list in its current order and renumbers the shortest stretch that saves the move, written as a `reorder` writes it, so the same field rules, unique index handling and `ranks-above-dependency` check apply. Moves and reorders of the same resource's `field` run one at a time, together with the creates and updates through this API that set the resource's `.position()` field ([data config](/reference/data-config/)), and a record of the stretch renumbered by another write between the move's read and its write refuses it with `412` too. <gap>A write of the position through the [PostgREST-compatible API](/reference/supabase-rest/) cannot make a move wait because that API taking the order lock is not implemented.</gap> A filter needs indexes as a list's does.
- **Result**: `{ results: [...] }`, one entry per operation in order: `create` and `update` give `record` and `etag`, `delete` gives `deleted: true`, `reorder` gives `records` (every key in order, with its etag), and `move` the records it numbered, in order, with their etags. Each of those records comes with `previous`, its value of `field` before the operation, which an undo puts back.
- **Failure**: nothing is written. The problem is the failing operation's own (`400`, `403`, `404`, `409`, `412`, `428`, ...) with `operation` (its index), `op` and `resource` added. A stale ETag anywhere is a `412` for the whole batch.

## Authentication

Real login is the app's [sign-in](/reference/auth/). Lower level:

`authenticate(request)` returns `{ user: { id, roles }, tenant? }` or throws `unauthorized(...)` (a `401` problem), or `new MissingCredentials(...)` (also a `401`) when the request carries no credential at all. Shipped: `jwtAuthenticator({ jwksUrl | keys, issuer?, audience?, rolesClaim?, tenantClaim?, tenant? })`, which verifies a bearer token with `jose` (`sub` is the user id; `tenant` fixes the tenant instead of reading a claim) and refuses a token bound to a key (`cnf`), which only a proof of that key may use, and the authenticator of the app's sign-in on top of it, which `authenticate` in the config sets ([Tokens and roles](/reference/auth/#tokens-and-roles)) and which also takes [OAuth access tokens for the API](/reference/auth/#oauth-tokens-for-the-api); an authenticator of the project's own is the default export of `auth/authenticate.ts`. No code path treats a request as a user without verifying a credential; the one exception is the [anonymous role](/reference/access/#anonymous-access), which the resources API gives a request that has none, when the project defines it.

## CORS

The API sends no CORS headers until it has something to allow: other websites in `cors` in the config (a list of origins, or `'*'` for any), which defaults to `PROTOBASE_CORS_ORIGINS` (`*` or comma separated http and https origins), other [origins of the app](/reference/auth/#several-origins), which are always allowed, or a [mobile section](/guides/mobile-app/), which allows the app's Capacitor origins, `capacitor://localhost` and `https://localhost`. `PROTOBASE_CORS_ORIGINS` refuses other schemes at startup.

- It covers `/api/*` but Better Auth's `/api/auth/*`, which checks origins itself (the mobile app [signs in](/guides/mobile-app/) through native HTTP, outside CORS), and [API functions](/guides/api-functions/) with a `cors` of their own; supabase-js's [`/api/sb`](/reference/auth/#supabase-js-and-supabasessr) is under it too.
- An allowed origin gets `Access-Control-Allow-Origin` with its name and `Vary: Origin`, or `*` with `'*'`. No credentials: browser code calls the API with a bearer token.
- Preflights are answered before authentication, for `authorization`, `content-type`, `if-match`, `if-none-match` and supabase-js's `apikey`, `x-client-info` and `x-supabase-api-version`, and kept for 10 minutes. `Location`, `ETag`, `X-Meta-Version` and `X-Protobase-Warning` are exposed.
- An API whose resources another app draws as [remote resources](/reference/remote-resources/#cors) lists that app's origin here.

## Safety

- Every request runs in a transaction with `SET LOCAL statement_timeout` (`statementTimeoutMs`, default 1 s), so a slow query fails where it runs instead of holding a connection that other requests wait for. List, search, get, histogram, series, map and seek requests are read-only, and each of their queries is a read-only transaction of its own, sent with its begin, timeout and commit, so a pooler in transaction mode holds a server connection only while Postgres runs it. On a pool that pipelines (node-postgres `pipeline: true`), each of those transactions takes one round trip to the database, and queries a request sends at the same time go out together, in one round trip. A list or search sends its page, its `total_size_estimate` and its `count=exact` count as one read-only transaction in one round trip, as they need nothing of each other; what reads the page's rows, such as row permissions and `labels`, follows it, and so does the page of a seek, which reads its anchors first. The pool `protobase dev` and `serve` open pipelines; a database you give `createAdmin` takes one round trip per statement unless its pool sets `pipeline: true`. Postgres's default isolation, READ COMMITTED, gives a request's statements no shared snapshot either way. A get or list that gets a live token is the exception: it runs its statements in one read-only REPEATABLE READ transaction, so they read one snapshot. A get whose record-level read rule decides it gets no token and reads no shared snapshot, and a list reads its card photos after that snapshot, in a transaction of their own. A create, an update with `If-Match` and a delete each go to the database as one transaction in one round trip on such a pool: the writer's settings, the write with its tenant, row filter and `If-Match` in its `where`, the record read back, then its lookup fields, which see what the write changed, and the commit, so no row is read or locked before the write. A write whose checks are decided in code from the stored record takes two round trips: a read-only transaction reads the record, then one transaction writes it with the ETag column as read in its `where`, so nothing is locked in between. Such checks are a `.validate()` rule on an update, a record-level rule, a row filter and mail sender fields, and an update with `If-Match: *`; a mail sender field given a new address also reads the person's From addresses, as it did before. A record-level filter on the record before the write is checked by a statement before the write, which lets a record gone or changed since the read through to the write's own `404`, `409` or `412`, and a row filter or record-level filter on the row as written by statements after it; each fails the transaction before it commits. A parent rule is checked by statements before the write, which check the caller's rules on each parent and its own parents and lock them until the write commits: `FOR KEY SHARE` for a parent the rule needs to read, so writes under one parent, such as messages in one channel, do not wait for each other, and `FOR NO KEY UPDATE` for one it needs to update or with a [rollup](/reference/data-config/#rollups-and-formulas) over the table written, so two writes that change it take turns rather than deadlock or count each other out. A trigger of your own that recomputes a parent from its records, as a rollup does, locks the parent row itself before it reads them, `FOR NO KEY UPDATE` when it changes no key: `FOR UPDATE` conflicts with the writes' `FOR KEY SHARE`, so two such writes would deadlock. A parent the row as written names in place of the one checked, such as one a default or trigger gives, is checked after the write; a caller without a tenant is refused a tenant-scoped parent with the write's `403` `access-denied`, while a record that names no parent passes; a parent whose record-level rule decides in code is read with the record, and the write requires its version or `updated_at` column as read, before the write and again after it; when the write's own triggers change that parent, the write runs again in a transaction, where the rule decides on the parent as written. A position with `after` is checked by a statement after the write, which refuses a pair it newly ranks wrong with the same `409` `ranks-above-dependency`. A create with a record-level rule, row filter, parent rule or position with `after` needs no read and takes one round trip, unless a record-level rule decides on its parent in code. A write that loses a race to another write on the same record is a `409` `changed-while-writing`, or a `412` when it was sent with an ETag (see [Writes](#writes)). A write keeps an interactive transaction, and takes several round trips, for `.prepare()`, encrypted fields, file fields with a file store, `.openExisting()`, a write hook that acts on the resource, a create of a resource with lookup fields, an undelete, an update or delete that reads first on a resource whose ETag hashes its fields, and a parent rule whose resources meet twice on the way up or whose record-level rule decides in code on a parent's parent, on a parent whose ETag hashes its fields, on a parent a create leaves to a default or on a parent an update moves the record to. <gap>A write under a parent whose record-level rule decides in code cannot reach the database in two round trips when that parent is a parent's parent, has no version or `updated_at` column, is left to a default or is the one an update moves to, because reading such a parent with the record is not implemented.</gap> <gap>A write under a parent rule whose resources meet twice on the way up, such as a folder in a folder, cannot reach the database in two round trips because telling a cycle of parents in SQL is not implemented.</gap> <gap>A write with `.prepare()` or a write hook cannot reach the database in two round trips because hooks that return their queries are not implemented.</gap> <gap>An update or delete that reads first on a resource without a version or `updated_at` column cannot reach the database in two round trips because guarding it with a hash of its fields is not implemented.</gap> <gap>A batch (`POST /api/v1:batchWrite`), a comment and the PostgREST-compatible and storage writes cannot reach the database in one round trip because sending them as batches is not implemented.</gap> A query that runs longer is stopped: a `504` `statement-timeout` that names the request, its limit and the ways out, such as `GET /api/v1/orders ran a query longer than 1 s, so the database stopped it. It may also have waited on a lock another transaction held, such as a migration while a deploy runs. Make the query faster, such as with an index or a narrower filter, or move the work into a function or job with longQueries: true, whose queries may run up to 30 s.` It goes to the app's error hook (`hooks/error.ts`, `createAdmin`'s `options.onUnhandledError`) and the [error tracker](#error-reporting) like a `500`. A read that needs longer has no way to opt out: give it an index, or move it into a [function](/guides/api-functions/#long-queries) or [job](/reference/jobs/) with `longQueries`.
- Under `protobase dev` and `serve`, a request waits at most 2 seconds for a free database connection. When every connection stays busy that long, it is a `503` `connections-busy` with `Retry-After: 1` that names the request, reported the same way, rather than a request that hangs behind slow ones. A request that finds room for a new connection waits up to 30 seconds for it to open, such as while a database that scaled to zero wakes.
- **Scan guard**: a list, `:search`, `:seek`, `:map` page, card photos, `:facets` (in `:batchAggregates` too) and `:aggregate` read only columns an index serves, so they stay cheap however many rows match. The server reads each table's valid indexes from the catalog once, then checks every column the caller's filter, the resource's `.tenant()` column (unless reading every tenant), the role's row filter, the sort's first field, a facet's or an aggregate's grouped field, the field of [`limit_per`](#first-rows-per-value), a [`read` parent](/reference/access/#records-that-belong-to-another)'s relation read and a [`related()`](#filtering-through-related-records) term's `field`, the columns of the parent's own row filter against the parent's table, and the subfilter's columns and `key` of a term against its resource's table:
  - Comparisons, `in`, null checks, sorts and facets need a btree index with the column as a key, every key before it pinned by the query: by `=` or `in` in the filter (outside `OR` and `NOT`), by the tenant or by soft delete. `(for_sale, status, published_at desc)` serves `for_sale = true AND status = "available"` sorted by `published_at desc`, but not `status` alone. `=` on text may use a pg_trgm index instead.
  - `limit_per` reads each value's records in the sort's order, so it needs one btree index with its field as a key and the sort's first field under it, `(task_id, created_at)` for `limit_per=task_id:3&order_by=created_at desc`; without an `order_by`, an index on its field alone.
  - Patterns (`name = "*port*"`), `regex()`, `similar()` and `search()` need a pg_trgm (GIN or GiST) index on each column they read, a `digitsEnd` search field one on its digits; JSON `field:value` needs a GIN index, of the default `jsonb_ops` for a text value, which `jsonb_path_ops` does not serve.
  - A partial index counts for nothing, and a resource on a plain view or a foreign table, which has no indexes of its own, is not checked.

  A column without one is a `400` `expensive-query` problem that names it, with `columns` (each `{ field, column, use, need, suggestion }`) and a `create index` `suggestion`; `scanGuard: { mode: 'warn' }` answers with an `X-Protobase-Warning` header instead, `'off'` disables it. The indexes are read when a table is first queried and kept for the process lifetime, so restart the server after adding one. [`protobase doctor`](/reference/cli/#doctor) judges every read the config makes by the same rule against the database's indexes, so a missing index fails it before a deploy instead of a page after.

## Errors

Every error is `application/problem+json` (RFC 9457) with `type` (`urn:protobase:problem:<slug>`), `title`, `status`, `detail`, `instance`. Filter and `order_by` errors add `parameter` and `errors: [{ code, message, hint, span: { start, end } }]`; invalid parameters add `errors: [{ parameter, message }]`. A create or update whose body fails the checks is `invalid-record` with `errors: [{ field, code, message, params, path }]`, `code` one of `required`, `invalid-value`, `read-only`, `unknown-field` and `invalid-record` (a `.validate()` rule); `params` is the limit an invalid value broke, such as `{ min }`, `{ max }` or a decimal's `{ precision, scale }`, and `path` the keys and indexes inside a JSON field's value it is about, such as `['name']`, when the rule gives one. The write of a [create](/reference/ui-config/#actions-that-create-a-record) or update action adds `input` to an error about a value one of its inputs filled, that input's name. Database constraint failures map to `409` or `400` without the raw message. A check violation naming a check the resource declares with [`.checks()`](/reference/data-config/#checks-the-database-makes) is a `400` `invalid-record` with `errors: [{ field: '_record', code, message }]`, or the check's `field` and `path` when it names them, `code` the check's name and `message` its label from the config, never the database's text; any other check violation is the generic `400`, and the server logs a warning with the constraint's name. A create or update that writes the position of a resource with `after` so a record ranks at or above one it depends on is a `409` `ranks-above-dependency`, as in a [`reorder`](#batch-writes). A create that repeats the values of a resource's [`.openExisting()`](/reference/data-config/#opening-an-existing-record) unique key is a `409` `conflict` with `existing: { key }`, the key of the record holding them as its address writes it, only when the caller may read that record; otherwise it is the plain `409`, as any unique conflict is. A delete that other records still point at is a `409` `conflict` with `blockedBy: { resource, field? }`: their resource, when the caller may list it, and its relation field pointing at the record, when they may filter by it, so a client can open those records; the admin app's toast names them, such as "Orders still point at this company.", with a link to that list. Postgres names one table of them only, so `blockedBy` holds one resource. A write that Postgres rolls back because it locked the same records as another write in the opposite order (a deadlock) is a `409` `conflict` too: nothing was written, so send it again. Anything unexpected is a `500` with a fixed detail, reported to the app's error hook (`hooks/error.ts`, `createAdmin`'s `options.onUnhandledError`) and, when it is set, the [error tracker](#error-reporting).

| Status | Slugs |
| --- | --- |
| 400 | `invalid-filter`, `invalid-order-by`, `invalid-parameter`, `invalid-key`, `invalid-record`, `malformed-json`, `expensive-query`, query-layer codes |
| 401 | `unauthenticated` |
| 403 | `access-denied`, `tenant-required` |
| 404 | `not-found` |
| 409 | `conflict`: a unique key, an exclusion constraint, a record other records point at, or a deadlock with another write, which may be sent again. `changed-while-writing`: another write changed the record between the read and the write of a write sent without an ETag; read it again and retry |
| 412 / 428 | `precondition-failed` / `precondition-required` |
| 503 | `read-only`: the database refuses writes, as during a deploy's write freeze; send the write again after `Retry-After`. `database-restarting`: the database or its connection pooler is shutting down, starting up or recovering from a crash; send the request again after `Retry-After`. `connections-busy`: every database connection stayed busy for 2 seconds (see [Safety](#safety)) |
| 504 | `statement-timeout`: a query ran past its limit (see [Safety](#safety)) |

### Error reporting

An app can send its errors to an error tracker of its own: [Sentry](https://sentry.io) or one that speaks its protocol, such as [Bugsink](https://www.bugsink.com) or [GlitchTip](https://glitchtip.com). It is off until a DSN, the address the tracker gives a project, is set in `errorReporting` or `PROTOBASE_SENTRY_DSN`; without one nothing is loaded or sent.

```ts
export default defineConfig({
  errorReporting: { dsn: 'https://<key>@errors.example.com/42', environment: 'staging' },
})
```

`release` names the version deployed, such as its commit, which the tracker groups errors by and marks as new or regressed; without it `PROTOBASE_SENTRY_RELEASE` names it. `tags` go on every error, the server's and the admin app's, such as `{ app: 'console' }` to tell apart the apps that report to one project. A tag's name is up to 32 letters, digits and `_ . : -`, and its value one line of up to 200 characters; another stops the app at start. Both reach the browser in `/api/meta` with the DSN, so the admin app reports with them and no code of the app's. The framework's own DSN (`PROTOBASE_FRAMEWORK_SENTRY_DSN`) gets the release too, but not the app's tags.

- **Server:** every `500` with the request it failed, and every `504 statement-timeout` and `503 connections-busy` with the request it names, under `dev`, `serve` and the runtime, besides the default export of `hooks/error.ts` or the console. Under `serve`, the runtime and `worker`, an uncaught exception or unhandled rejection too, which then still ends the process with exit code 1. <gap>The assistant and MCP tool calls cannot leave a database restart's `503` unreported because their reporting check knows only the write freeze's `read-only`.</gap>
- **Admin app:** uncaught errors and the errors of components that fail to draw. `/api/meta` names the DSN to every signed-in caller, as a browser app always shows its own. Only the app's own errors are sent: `build` and `build-shell` mark every script they write as the app's, and an error none of whose stack frames is in a marked script, such as one raised by a browser extension or a script the browser injects, is dropped. Under `dev`, whose scripts are not built, every error is sent.
- Errors only, with no performance tracing. Before an event leaves, the values of authorization headers, cookies, passwords, tokens, codes, private keys, DSNs and other credentials, in fields and in URLs, are replaced by `[Filtered]`, and so are credentials written inside any text: the password of a `user:password@` address, a `Bearer` or `Basic` token, and a `code`, `state` or token query parameter.
- The admin app's reports carry less: the SDK collects no user, cookies, headers, bodies, URL queries, local variables or console lines; the request's URL and a breadcrumb's `url`, `from` and `to` lose their query and fragment, which can hold an OAuth sign-in's code and state; and a request's cookies, body and query string are left out. `browser: { urlQueries: true }` keeps URLs' queries and the query string, their credential parameters still filtered by name; nothing else widens it. A call that fails on the network reports with the stack of the code that made it and `contexts.call`, its method and path; the refusal that ended the admin app's own session (a `401` with a fresh token) is not reported, as it only asks the person to sign in again; another API's `401` is.
- `environment` names the deployment in the tracker; without it the tracker's default, `production`. `errorReporting: false` turns reporting off whatever the environment says. A DSN that is no `http(s)` URL with a key and a project id stops startup.
- `browser` sends the admin app's errors to a project of their own, as an app that keeps its pages' errors apart from its server's does: `dsn`, else `PROTOBASE_BROWSER_SENTRY_DSN`, else the server's DSN, and `tags` of the browser's own besides the shared ones. With a browser DSN alone, only the admin app reports. `browser: false` keeps the admin app from reporting while the server does.

```ts
export default defineConfig({
  errorReporting: { release: process.env.COMMIT, browser: { dsn: process.env.PAGES_DSN, tags: { page: 'console' } } },
})
```

#### Whose an error is

The server tells the app's errors from those of Protobase and the host it runs on, as error trackers tell an app's frames from the rest: an error is the app's when the frame that threw it, the first past the runtime's own, is in the app's own code (the bundle's folder under `serve`, the runtime and `worker`, the project's under `dev`, outside `node_modules`), or when it is an `AppError`, which Protobase throws for what the app must fix in its config, environment or migrations. The same rule gives the runtime's [exit code](/reference/cli/#exit-codes).

| `PROTOBASE_FRAMEWORK_SENTRY_DSN` | the app's DSN gets | `PROTOBASE_FRAMEWORK_SENTRY_DSN` gets |
| --- | --- | --- |
| unset | every error | |
| set | the app's errors | the rest |
| set, with `PROTOBASE_SENTRY_FRAMEWORK_ERRORS=true` | every error | the rest |

A host that runs apps for others sets `PROTOBASE_FRAMEWORK_SENTRY_DSN` to its own tracker, so each app's developer sees what they can fix and the host sees what it must. `errorReporting: false` turns off the app's DSN alone. The admin app's errors go to the app's DSN.

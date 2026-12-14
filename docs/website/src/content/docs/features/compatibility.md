---
title: Compatibility and moving from other systems
description: Apps written for other systems that keep working on Protobase, and moving their data and code over.
---

## Supabase

- [Supabase import](/reference/cli/#import-supabase): Moves a Supabase project into Protobase, with schema, data, users, functions, storage and scheduled jobs, and a coding agent's skill finishes what its report leaves.
- [Create a project on a Supabase database](/getting-started/#on-a-supabase-database): your Supabase users sign in to the new project with their own passwords, and Supabase's own auth schema stays as Supabase set it up.
- [Supabase client API](/reference/supabase-rest/): supabase-js `from()` and `rpc()` calls keep working, under the tables' RLS policies.
- [Turning on the Supabase-compatible API](/reference/supabase-rest/#turning-it-on): Everything under `/api/sb` stays off until the config turns it on, and answers each client with what to set; API keys alone do not turn it on.
- [Functions rpc() may call](/reference/supabase-rest/#functions): `rpc()` reaches only the functions the config lists, and the functions the app's role makes are executable only by roles that hold `EXECUTE` on them, by a grant to them or to a role they are members of.
- [Live tokens of supabase-js reads](/reference/supabase-rest/#live-tokens): A read with `Prefer: live` gives a token of its rows for the relay's live queries, built from the table's RLS policies for the caller, or says which policy keeps it from one and how to rewrite it.
- [Supabase Auth](/reference/auth/#supabase-js-and-supabasessr): `supabase.auth` and `@supabase/ssr` calls keep working.
- [Supabase Storage](/reference/supabase-storage/): supabase-js storage calls keep working, over the app's file storage.
- [Supabase Realtime](/reference/supabase-realtime/): Database changes, broadcast and presence through supabase-js channels, private ones authorized by the policies on `realtime.messages`, broadcasts sent from a server without joining a channel, and broadcasts from the database with `realtime.send()` and `realtime.broadcast_changes()`, across [several processes](/reference/supabase-realtime/#several-processes) serving one app.
- [Supabase Realtime on the relay](/reference/supabase-realtime-client/): supabase-js style channels, loaded on demand, whose `postgres_changes` listeners follow live queries over the app's relay, with their filters and the reader's access, and whose broadcasts, presence and private topics, and the database's broadcasts, go through the relay too, so the app and its database can sleep while pages stay subscribed.
- [supabase-js topics on the relay](/reference/realtime-relay/#supabase-js-topics): A page using supabase-js's key and access token joins the relay channel of a Supabase Realtime topic, private ones as the policies on `realtime.messages` allow, checked once at the join.
- [Edge Functions](/guides/api-functions/#functions-moved-from-supabase): Functions moved from Supabase answer at their old addresses.

## AWS Step Functions

- [Step Functions import](/reference/workflows/#importing-from-step-functions): A JSONata state machine exported from AWS Step Functions saves and runs as a workflow, its HTTP tasks as `app:http` steps that send the same request and give the same result, and what does not run here exactly, its other service tasks included, is refused by name.
- [Task callbacks](/reference/workflows/#waiting-for-an-outside-result): A step that waits for an outside result takes the SendTaskSuccess, SendTaskFailure and SendTaskHeartbeat calls a caller written for AWS Step Functions sends, unchanged.

## Template paths

- [Paths and scopes](/reference/layouts/#paths-and-scopes): Layout paths follow Mustache's context-stack lookup and Handlebars' path grammar: `../`, `this`, `./`, `@root`, `@index`, `@first` and `@last`, though `@root` cannot be read yet. Protobase differs in three ways: a placeholder is escaped for the string it lands in, such as a filter's quoted value, rather than for HTML; `@params` names a [page parameter](/reference/layouts/#page-parameters), which a `SelectInput` sets; and a name no record around it has fails the build instead of drawing empty.

## react-admin

- [Related records](/reference/layouts/#related-records): Layouts take react-admin's `ReferenceManyField`, `ReferenceArrayField`, `ArrayField`, `RecordsIterator` and `ReferenceField` with their names, props and defaults: `sort` is the key descending, and a `ReferenceManyField`'s `source` is `id` and its `perPage` 25.
- [Filters and sorts on related records](/reference/layouts/#related-records): `filter` is AIP-160 text or the condition builder's arrow, since an object cannot say `OR`, and `sort` a list of fields, `['claimed_at desc']`; react-admin's `{ field: value }` and `{ field, order }` objects are not taken.
- [Page size of related records](/reference/layouts/#related-records): A list reads at most 500 records, the API's largest page, which is also a `ReferenceArrayField`'s `perPage` where react-admin's is 1000.
- [Items of an ArrayField](/reference/layouts/#related-records): A text item of an `ArrayField` is read as `this`. An `ArrayField` takes no `filter`, `sort` or `perPage` yet.
- [RecordsIterator without functions](/reference/layouts/#related-records): `RecordsIterator` takes no `render`, `data`, `total` or `isPending`, as a layout holds no functions and the list around it gives the rest.
- [SelectInput in the address](/reference/layouts/#page-parameters): `SelectInput` takes react-admin's `source`, `choices` as `{ id, name }`, `label` and `defaultValue`, and writes its choice into the page's address as `?<source>=<id>`, read as `@params.<source>`, instead of into a form.
- [Links of a ReferenceField](/reference/layouts/#related-records): A `ReferenceField` links to the record's page for both `edit` and `show`, as a record has one page.

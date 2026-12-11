---
title: Supabase Realtime on the relay
description: supabase-js style channels from @protobase/client/realtime, loaded on demand, whose postgres_changes listeners follow live queries over the app's relay, under the tables' RLS policies.
---

:::caution[In development]
It runs on [live tokens of supabase-js reads](/reference/supabase-rest/#live-tokens) and the [relay](/reference/realtime-relay/)'s live queries, which are in development. Broadcast and presence are not supported yet: see [Broadcast and presence](#broadcast-and-presence).
:::

`@protobase/client/realtime` makes channels as supabase-js's realtime-js does, `channel(topic).on('postgres_changes', ...).subscribe()`, in the page itself. Each listener becomes a live query on the app's [relay](/reference/realtime-relay/), whose changes service reads the database's logical replication, so changes arrive as they commit and the app and its database can sleep while pages stay subscribed. Unlike the [Realtime socket](/reference/supabase-realtime/) the app serves, it needs an app with `realtime.relay`, API keys and a relay with a changes service.

It is an entry point of its own: load it with a dynamic import, so a page that never subscribes downloads none of it. The default client and the admin app never import it, which `bun run check:boundaries` holds them to.

## Swapping it in

`createRealtimeClient({ url, key, accessToken })` takes what supabase-js's `createClient` takes: the app's `/api/sb` URL, its publishable key and, as supabase-js's `accessToken` option does, a function giving the signed-in person's access token, or `null` while nobody is. It returns what supabase-js's client gives for its channels: `channel(topic, { config })`, `getChannels()`, `removeChannel(channel)` and `removeAllChannels()`. Code that called `supabase.channel(...)` calls `realtime.channel(...)` instead, with the same listeners and callbacks.

```ts
import { createClient } from '@supabase/supabase-js'

const supabase = createClient('https://my-app.example.com/api/sb', 'sb_publishable_...')
const { createRealtimeClient } = await import('@protobase/client/realtime')
const realtime = createRealtimeClient({
  url: 'https://my-app.example.com/api/sb',
  key: 'sb_publishable_...',
  accessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
})

const channel = realtime
  .channel('my-todos')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'todos', filter: 'done=eq.false' }, (payload) => console.log(payload.eventType, payload.new))
  .subscribe((status, error) => console.log(status, error?.message))

await realtime.removeChannel(channel)
```

The channels read and listen as the person the access token names, through [`/api/sb/auth/v1`](/reference/auth/#supabase-js-and-supabasessr), or as a visitor with the key alone. They share one relay socket of their own, connected with a [ticket](/reference/realtime-relay/#tickets) of the same key and token. `timeout` is how long `subscribe` waits before it reports `TIMED_OUT`, 10 seconds by default, and `pollInterval` how often a table that gives no live token is read again, 30 seconds by default.

## Which tables and filters

A listener names one table of the `public` schema, a [resource](/reference/data-config/#resource) of the app, with `table`, and `event` (`INSERT`, `UPDATE`, `DELETE` or `*`) and `filter`. For it the client reads a [live token](/reference/supabase-rest/#live-tokens), `GET /api/sb/rest/v1/<table>?<filter>&limit=1` with `Prefer: live`, which carries the rows the table's read policies let the person see, and the filter, as conditions on the row, and joins a live query of its own with it. A filter is realtime-js's, `column=operator.value`, which the read takes as the PostgREST filter it is, so the API checks it as for any read and refuses one it does not know with `CHANNEL_ERROR`. <gap>A listener cannot follow every table of a schema, leaving out `table` or naming `*`, because listing the tables a caller may read is not implemented.</gap>

### Tables read again in place of live changes

A table whose read gives no token, such as one whose policy reads other rows (`exists (...)`, `in (select ...)`, a function of the app's), reads the clock (`now()`) or compares in a way the change stream does not (`like`, two columns), or a filter with no form in it, such as `like`, is read again instead: every `pollInterval`, the client reads the rows the filter keeps, at most 1,000, and tells the rows that came, changed and went since the last read, by the table's key, as `INSERT`, `UPDATE` with the row before as `old`, and `DELETE`. It says so once in the console, with the table, the policy or filter, why and how to rewrite it, as the read's [`Protobase-Live-Unavailable`](/reference/supabase-rest/#live-tokens) gives them. A listener whose filter keeps more than 1,000 rows of such a table fails with `CHANNEL_ERROR`.

## What a listener receives

Each change comes as realtime-js hands it to a listener: `{ schema, table, commit_timestamp, eventType, new, old, errors: null }`.

- `new` is the whole row, every column the person may select; `old` is the row before an update or delete when the table has `replica identity full`, and otherwise the key alone for a delete and `{}` for an update, as on a table without it.
- Values are typed as Postgres writes the row as JSON, by the column types the live read names: numbers, booleans and JSON as such, timestamps as ISO 8601 text, the rest as text.
- An update that takes a row out of the filter, or out of what the person may read, is not sent, as realtime-js would not hear of it. A row that comes into it is sent as an `UPDATE`.
- A delete reaches a listener whose filter or policy reads columns other than the key only when the table has `replica identity full`, since the change stream otherwise does not know the deleted row's other columns.
- `commit_timestamp` is when the page received the change. <gap>A change cannot carry its commit time because passing it on through the relay is not implemented.</gap>

Changes come in commit order. When the live token expires, after an hour at most, the socket connects again, or the person's [access changes](/reference/live/#refreshing-access), each live query joins again with a fresh token after the last change it heard, so nothing in between is missed; when the changes service no longer has those changes, it starts again from a new read, and what went by meanwhile is not sent.

## Statuses

`subscribe(callback)` reports realtime-js's statuses: `SUBSCRIBED` once every listener's live query joined or its table was read, `TIMED_OUT` while that takes longer than the timeout, `CHANNEL_ERROR` with an `Error` saying why, and `CLOSED` once the channel is removed or unsubscribed. A channel whose socket dropped reports `CHANNEL_ERROR`, joins again once it is back and reports `SUBSCRIBED`; one whose sign-in session ended, or whose app has no relay, reports `CHANNEL_ERROR` and stays so. Subscribing a channel twice throws, as in realtime-js.

## Broadcast and presence

<gap>A channel cannot broadcast or track presence because the relay's channels of supabase-js topics are not implemented yet.</gap> A channel with a `broadcast` or `presence` listener, or with `config.broadcast` or `config.presence`, fails with `CHANNEL_ERROR`, and `send`, `track` and `untrack` answer `error`.

---
title: Supabase Realtime on the relay
description: supabase-js style channels from @protobase/client/realtime, loaded on demand, whose postgres_changes listeners follow live queries over the app's relay.
---

:::caution[In development]
It runs on [live tokens](/reference/live/#live-tokens) and the [relay](/reference/realtime-relay/)'s live queries, which are in development. Presence is not supported, and neither is a page signed in through `supabase.auth`: see [Who it reads as](#who-it-reads-as) and [Broadcast and presence](#broadcast-and-presence).
:::

`@protobase/client/realtime` makes channels as supabase-js's realtime-js does, `channel(topic).on('postgres_changes', ...).subscribe()`, in the page itself. Each listener becomes a live query on the app's [relay](/reference/realtime-relay/), whose changes service reads the database's logical replication, so changes arrive as they commit and the app and its database can sleep while pages stay subscribed. Unlike the [Realtime socket](/reference/supabase-realtime/) the app serves, it needs an app with `realtime.relay` and a relay with a changes service.

It is an entry point of its own: load it with a dynamic import, so a page that never subscribes downloads none of it. The default client and the admin app never import it, which `bun run check:boundaries` holds them to.

```ts
import { createClient } from '@protobase/client'

const client = createClient({ baseUrl: 'https://my-app.example.com/api/v1', token })
const { createRealtimeClient } = await import('@protobase/client/realtime')
const realtime = createRealtimeClient({ baseUrl: 'https://my-app.example.com/api/v1', token, client })

const channel = realtime
  .channel('my-todos')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'todos', filter: 'done=eq.false' }, (payload) => console.log(payload.eventType, payload.new))
  .subscribe((status, error) => console.log(status, error?.message))

await realtime.removeChannel(channel)
```

## Swapping it in

`createRealtimeClient(options)` takes `createClient`'s options, the API's `baseUrl` and the `token` among them, and returns what supabase-js's client gives for its channels: `channel(topic, { config })`, `getChannels()`, `removeChannel(channel)` and `removeAllChannels()`. Code that called `supabase.channel(...)` calls `realtime.channel(...)` instead, with the same listeners and callbacks. With `client`, the channels share that client's relay socket, such as the one the page's own `client.relay` uses; without it, they open their own. `timeout` is how long `subscribe` waits before it reports `TIMED_OUT`, 10 seconds by default.

### Who it reads as

The channels read and listen as the person the `token` signs in, through the app's own [sign-in](/reference/auth/), as `createClient` does, or as a visitor of the `anonymous` role without one. <gap>A page signed in through `supabase.auth` cannot subscribe with its access token because accepting that token on `/api/v1` and the relay's tickets is not implemented.</gap>

## Which tables and filters

A listener follows the tables of the [`.live()`](/reference/live/) resources the person may read, by `schema` (`public` when left out, `*` for any), `table` (every live table of the schema when left out or `*`), `event` (`INSERT`, `UPDATE`, `DELETE` or `*`) and `filter`. For each such table it reads a [live token](/reference/live/#live-tokens), `GET /api/v1/<resource>?page_size=1&filter=<filter>` with `Prefer: live`, which carries the resource's access rules for that person and the filter as conditions on the row, and joins a live query of its own with it.

A filter is realtime-js's, one condition, `column=operator.value`: `eq`, `neq`, `lt`, `lte`, `gt`, `gte`, `in.(a,b)`, and `is.null`, `is.true` or `is.false`. The column must be a filterable field of the resource; the API checks its value as for any list filter. A filter that cannot be written as a live token's condition, such as a text pattern (`like`, `ilike`), a date or a timestamp, a table that is no live resource of the person's, and a filter the API refuses fail the channel with `CHANNEL_ERROR`. <gap>A listener cannot filter with `like`, `ilike`, `match` or `imatch` because matching text patterns in the change stream is not implemented.</gap>

## What a listener receives

Each change comes as realtime-js hands it to a listener: `{ schema, table, commit_timestamp, eventType, new, old, errors: null }`.

- `new` is the whole row, every field the person may read; `old` is the row before an update or delete when the table has `replica identity full`, and otherwise the key alone for a delete and `{}` for an update, as on a table without it.
- Values are typed as Postgres writes the row as JSON: numbers, booleans and JSON as such, timestamps as ISO 8601 text, the rest as text.
- An update that takes a row out of the filter, or out of what the person may read, is not sent, as realtime-js would not hear of it. A row that comes into it is sent as an `UPDATE`.
- A delete reaches a listener whose filter or access rule reads columns other than the key only when the table has `replica identity full`, since the change stream otherwise does not know the deleted row's other columns.
- `commit_timestamp` is when the page received the change. <gap>A change cannot carry its commit time because passing it on through the relay is not implemented.</gap>

Changes come in commit order. When the live token expires, after an hour at most, the socket connects again, or the person's [access changes](/reference/live/#refreshing-access), each live query joins again with a fresh token after the last change it heard, so nothing in between is missed; when the changes service no longer has those changes, it starts again from a new read, and what went by meanwhile is not sent.

## Statuses

`subscribe(callback)` reports realtime-js's statuses: `SUBSCRIBED` once every live query joined, `TIMED_OUT` while that takes longer than the timeout, `CHANNEL_ERROR` with an `Error` saying why, and `CLOSED` once the channel is removed or unsubscribed. A channel whose socket dropped reports `CHANNEL_ERROR`, joins again once it is back and reports `SUBSCRIBED`; one whose sign-in session ended, or whose app has no relay, reports `CHANNEL_ERROR` and stays so. Subscribing a channel twice throws, as in realtime-js.

## Broadcast and presence

A channel named as a relay channel, `<resource>/<key>` such as `conversations/7`, hears with `broadcast` listeners the [client events](/reference/realtime-relay/#client-events) others send there, `{ type: 'broadcast', event, payload }`, and sends one with `send({ type: 'broadcast', event, payload })`, which answers `ok`, or `error` for an event the relay refuses. The channel joins its relay channel when it has a `broadcast` listener or `config.broadcast`, and `SUBSCRIBED` waits for that join. <gap>A channel cannot hear its own broadcasts with `config.broadcast.self` because the relay sending a client event back to the socket it came from is not implemented.</gap> <gap>A channel cannot broadcast on a topic that is no relay channel because relay channels that belong to no record are not implemented.</gap>

<gap>A channel cannot track or hear presence because presence per channel on the relay, which keeps it per person over all their devices, is not implemented.</gap> A channel with a `presence` listener or `config.presence` fails with `CHANNEL_ERROR`, and `track` and `untrack` answer `error`.

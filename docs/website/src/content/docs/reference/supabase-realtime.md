---
title: Supabase Realtime
description: supabase-js style channels from @protobase/client/realtime, loaded on demand, with postgres_changes, broadcast and presence over the app's relay, under the tables' and realtime.messages' RLS policies.
---

`@protobase/client/realtime` makes channels as supabase-js's realtime-js does, `channel(topic).on('postgres_changes' | 'broadcast' | 'presence', ...).subscribe()`, in the page itself. Each `postgres_changes` listener becomes a live query on the app's [relay](/reference/realtime-relay/), whose changes service reads the database's logical replication, so changes arrive as they commit, and broadcasts and presence go between pages through the relay, so the app and its database can sleep while pages stay subscribed. It needs an app on the relay that turns on its [Supabase-compatible API](/reference/supabase-rest/#turning-it-on) with `supabaseApi` and has API keys, and a relay with a changes service. While `supabaseApi` is off, or the app has no key, `/api/sb/realtime/v1` answers `404` and names the setting. The app serves no Realtime-compatible socket of its own, so supabase-js's own `channel()` has nothing to join: `/api/sb/realtime/v1` answers only the relay's joins and the [broadcast API](#broadcast-without-a-channel).

It is an entry point of its own: load it with a dynamic import, so a page that never subscribes downloads none of it. The default client and the admin app never import it, which `bun run check:boundaries` holds them to.

## Swapping it in

`createRealtimeClient({ url, key, accessToken })` takes what supabase-js's `createClient` takes: the app's `/api/sb` URL, its publishable key and, as supabase-js's `accessToken` option does, a function giving the signed-in person's access token, or `null` while nobody is. It returns what supabase-js's client gives for its channels: `channel(topic, { config })`, which gives the channel the client has on that topic if there is one, as realtime-js does, `getChannels()`, `removeChannel(channel)`, `removeAllChannels()` and `setAuth()`. Code that called `supabase.channel(...)` calls `realtime.channel(...)` instead, with the same listeners and callbacks.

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

The channels read and listen as the person the access token names, through [`/api/sb/auth/v1`](/reference/auth/#supabase-js-and-supabasessr), or as a visitor with the key alone. They share one relay socket of their own, connected with a [ticket](/reference/realtime-relay/#tickets) of the same key and token. Call `setAuth()` when supabase-js signs in, out or refreshes its session, such as from `supabase.auth.onAuthStateChange`: every subscribed channel joins again with the token `accessToken` gives then, so its tables and private topics follow what that token may read. Once the token names another sign-in session, or none, the socket connects again with a ticket of it first. `timeout` is how long `subscribe` waits before it reports `TIMED_OUT`, 10 seconds by default, and `pollInterval` how often a table that gives no live token is read again, 30 seconds by default.

## Which tables and filters

A listener names one table of the `public` schema, a [resource](/reference/data-config/#resource) of the app, with `table`, and `event` (`INSERT`, `UPDATE`, `DELETE` or `*`) and `filter`. For it the client reads a [live token](/reference/supabase-rest/#live-tokens), `GET /api/sb/rest/v1/<table>?<filter>&limit=1` with `Prefer: live`, which carries the rows the table's read policies let the person see, and the filter, as conditions on the row, and joins a live query of its own with it. A filter is realtime-js's, `column=operator.value`, which the read takes as the PostgREST filter it is, so the API checks it as for any read and refuses one it does not know with `CHANNEL_ERROR`. <gap>A listener cannot follow every table of a schema, leaving out `table` or naming `*`, because listing the tables a caller may read is not implemented.</gap>

### Tables read again in place of live changes

A table whose read gives no token, such as one whose policy reads other rows (`exists (...)`, `in (select ...)`, a function of the app's), reads the clock (`now()`) or compares in a way the change stream does not (`like`, two columns), or a filter with no form in it, such as `like`, is read again instead: every `pollInterval`, the client reads the rows the filter keeps, at most 999, and tells the rows that came, changed and went since the last read, by the table's key, as `INSERT`, `UPDATE` with the row before as `old`, and `DELETE`. It says so once in the console, with the table, the policy or filter, why and how to rewrite it, as the read's [`Protobase-Live-Unavailable`](/reference/supabase-rest/#live-tokens) gives them. A listener whose filter keeps more than 999 rows of such a table fails with `CHANNEL_ERROR`.

## What a listener receives

Each change comes as realtime-js hands it to a listener: `{ schema, table, commit_timestamp, eventType, new, old, errors: null }`.

- `new` is the whole row, every column the person may select; `old` is the row before an update or delete when the table has `replica identity full`, and otherwise the key alone for a delete and `{}` for an update, as on a table without it.
- Values are typed as Postgres writes the row as JSON, by the column types the live read names: numbers, booleans and JSON as such, timestamps as ISO 8601 text, the rest as text.
- An update that takes a row out of the filter, or out of what the person may read, is not sent, as realtime-js would not hear of it. A row that comes into it is sent as an `UPDATE`.
- A delete reaches a listener whose filter or policy reads columns other than the key only when the table has `replica identity full`, since the change stream otherwise does not know the deleted row's other columns.
- `commit_timestamp` is when the page received the change. <gap>A change cannot carry its commit time because passing it on through the relay is not implemented.</gap>

Changes come in commit order. When the live token expires, after an hour at most, the socket connects again, or the person's [access changes](/reference/live/#refreshing-access), each live query joins again with a fresh token after the last change it heard, so nothing in between is missed; when the changes service no longer has those changes, it starts again from a new read, and what went by meanwhile is not sent. A live query the relay ends because a release [changed the access rules](/reference/live/#when-the-access-rules-change) starts again from a new read the same way; one ended more than three times in a minute waits 30 seconds before it joins again, and one whose read is refused or says the session ended reports `CHANNEL_ERROR`.

## Statuses

`subscribe(callback)` reports realtime-js's statuses: `SUBSCRIBED` once every listener's live query joined or its table was read, and the topic's channels joined, `TIMED_OUT` while that takes longer than the timeout, `CHANNEL_ERROR` with an `Error` saying why, and `CLOSED` once the channel is removed or unsubscribed. A channel whose socket dropped reports `CHANNEL_ERROR`, joins again once it is back and reports `SUBSCRIBED`; one whose sign-in session ended, or whose app has no relay, reports `CHANNEL_ERROR` and stays so. Subscribing a channel twice throws, as in realtime-js.

## Broadcast and presence

A channel with a `broadcast` or `presence` listener, with `config.broadcast`, `config.presence` or `config.private`, or with no `postgres_changes` listener, also joins its topic's [channels on the relay](/reference/realtime-relay/#supabase-js-topics): the app adds the channel's socket to them, and the socket joins them, again after each reconnect and each `setAuth()`.

- **Broadcast:** `send({ type: 'broadcast', event, payload })` sends `payload`, a JSON object, to the topic's other sockets, whose `broadcast` listeners of that event, or `*`, get `{ type: 'broadcast', event, payload }`. With `config.broadcast.self` the channel's own listeners get it too, and with `config.broadcast.ack` `send` waits for the relay and answers `ok`, `error` when the relay refused it, such as over its rate, or `timed out`; otherwise it answers `ok` at once. Sent before the channel joined, it goes through the app's [broadcast API](#broadcast-without-a-channel), as realtime-js does. The relay keeps a few event names for itself, such as `presence_state`, `heartbeat` and `phx_*`, and refuses them. A topic carries at most 100 events a second, each at most 256 KiB.
- **From the app and the database:** a broadcast the app sends without a channel, with `httpSend()` or `POST /api/sb/realtime/v1/api/broadcast`, and one the database sends with `realtime.send()` or `realtime.broadcast_changes()`, which the changes service publishes as it commits, reaches the same listeners, private ones only on the private topic.
- **Presence:** `track(payload)` lists or replaces the socket's presence on the topic, under `config.presence.key`, or a key the relay makes for the socket, and `untrack()` takes it off; both wait for the relay as `send` with `ack` does. `presenceState()` gives every key's presences as realtime-js does, `{ [key]: [{ presence_ref, ...payload }] }`, and `presence` listeners get `sync`, `join` with `key`, `currentPresences` and `newPresences`, and `leave` with `key`, `currentPresences` and `leftPresences`. A presence is at most 10 KiB, and a topic has at most 1,000.
- **Private topics:** with `config.private`, the topic joins as the policies on `realtime.messages` allow, checked once when it joins: its broadcasts if the person may read them and its presence if they may read it, each to receive only when they may not send there, so their `send` or `track` there answers `error`. A topic they may read nothing of fails with `CHANNEL_ERROR` and Supabase's message, `Unauthorized: You do not have permissions to read from this Channel topic: <topic>`.

## Broadcast without a channel

A backend or an edge function broadcasts without joining a channel, as on Supabase: supabase-js's `httpSend()`, and `send()` on a channel that has not joined, send it over `POST /api/sb/realtime/v1/api/broadcast`, which the app serves with the relay. The request carries the app's key in `apikey` and, for a user, their token in its bearer, and is answered `202`; one without a key of the app is refused with `401`.

```ts
const room = supabase.channel('room')
await room.httpSend('cursor', { x: 1, y: 2 })
await supabase.removeChannel(room)
```

`POST /api/sb/realtime/v1/api/broadcast` takes Supabase's batch, `{ "messages": [{ "topic": "room", "event": "cursor", "payload": { "x": 1 }, "private": false }] }`, of at most 100 messages, each with an object payload. `httpSend()` sends one message to `POST /api/sb/realtime/v1/api/broadcast/<topic>/events/<event>`, `?private=true` for a private one, with a JSON object; binary bytes, which the relay does not carry, are refused with `415`. Each message goes to its topic's relay channel, `sb:<topic>` or `sb-private:<topic>`, as an event of its name with its payload, to the pages joined there. A body is at most 256 KiB, a topic and an event at most 255 bytes each, and a request that would take a topic over 100 broadcasts a second in the serving process is refused with `429` and sends nothing. A private message is sent only when the caller may send broadcasts on its topic by the [policies on `realtime.messages`](#private-topics-policies): a batch drops one it may not send, as Supabase does, and `httpSend()` is refused with `403`. A message the relay refuses, such as one of an event name it keeps for itself like `presence`, is answered with `422`, after a batch sent its other messages. <gap>A policy cannot read a broadcast request's headers in `request.headers` because passing them to the checks is not implemented.</gap>

## Broadcast from the database

SQL and triggers broadcast with Supabase's `realtime.send(payload, event, topic, private)` and `realtime.broadcast_changes(topic, event, operation, table, schema, new, old)`. A trigger as Supabase's docs write one keeps working:

```sql
create function public.todos_broadcast() returns trigger security definer language plpgsql as $$
begin
  perform realtime.broadcast_changes('todos:' || coalesce(new.list_id, old.list_id), tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
  return null;
end
$$;

create trigger todos_broadcast after insert or update or delete on public.todos for each row execute function public.todos_broadcast();
```

In an app with the [relay](/reference/realtime-relay/#supabase-js-topics), [`protobase migration`](/reference/cli/#migration) writes `realtime.send()` and `realtime.broadcast_changes()` itself, with Supabase's signatures, in the `realtime` schema, replacing the ones an import made. Each call sends no row: it emits one transactional logical message with the prefix `protobase_broadcast` and the content `{ "topic", "event", "payload", "private" }` as JSON, `topic` as the call names it and `payload` with an `id` when it had none. `broadcast_changes()` sends `{ operation, table, schema, record, old_record }`, `record` and `old_record` each the whole row or `null`. `private` is `true` unless the call says `false`, as on Supabase. A transaction rolled back emits nothing, and `realtime.messages` stays empty, keeping only its policies, which decide who receives when a topic joins. The relay's changes service reads the messages from the WAL once their transaction commits, in commit order, and publishes each to the topic's relay channel, so the app need not be awake: the host that runs the changes service gives it a [relay destination](https://github.com/PrototeamHQ/protobase-changes#database-broadcasts) with the app's relay publish command and the prefixes `sb:` and `sb-private:`. Whatever role calls `realtime.send()` sends, since no row is inserted for the policies to check; the API serves no function of the `realtime` schema, so a call comes only from the app's own SQL, such as a trigger. <gap>Under `protobase dev`, the database's broadcasts cannot reach pages because giving dev's changes service a relay destination is not implemented.</gap>

## Private topics' policies

A private topic is authorized as Supabase Realtime Authorization does it: by the row security policies on `realtime.messages`, which say who may receive and who may send each extension's messages, `broadcast` or `presence`, and `realtime.topic()`, the topic without its `realtime:` prefix:

```sql
create policy "members hear their rooms" on realtime.messages for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence') and exists (
    select 1 from public.room_members m where m.user_id = (select auth.uid()) and 'room:' || m.room_id = (select realtime.topic())));

create policy "members send to their rooms" on realtime.messages for insert to authenticated
  with check (exists (
    select 1 from public.room_members m where m.user_id = (select auth.uid()) and 'room:' || m.room_id = (select realtime.topic())));
```

[`import supabase`](/reference/cli/#import-supabase) carries a project's policies on `realtime.messages` over. A project that writes its own makes the table first, with Supabase's columns, in a migration:

```sql
create schema realtime;
create table realtime.messages (topic text not null, extension text not null, payload jsonb, event text, private boolean,
  updated_at timestamp not null default now(), inserted_at timestamp not null default now(), id uuid not null default gen_random_uuid() primary key);
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '')::text $$;
alter table realtime.messages enable row level security;
grant usage on schema realtime to anon, authenticated;
grant select, insert on realtime.messages to anon, authenticated;
```

Each check inserts its messages in a transaction it rolls back, so they stay out of the table: the app's database role must own it, or bypass row security. A policy that fails, such as one calling a function that raises, allows nothing. Without `realtime.messages`, every private topic is refused.

## Moved projects

A project [moved from Supabase](/reference/cli/#import-supabase) keeps what its database needs for Realtime: [`.live()`](/reference/live/) on the tables of the `supabase_realtime` publication, `realtime.messages` with its row security policies, and `realtime.send()` and `realtime.broadcast_changes()`. Its pages swap supabase-js's `channel()` for this client's. In an app without the relay, the import's `realtime.send()` still writes its messages into `realtime.messages`, which nothing sends on, and every process serving the app deletes those more than 48 hours old: once it starts, then every 10 minutes.

---
title: Realtime relay
description: Hand the app's realtime connections to a relay, so the app and its database can sleep while people stay connected.
---

The app can hand its realtime connections to a relay, the open source [protobase-realtime](https://github.com/PrototeamHQ/protobase-realtime) server: the relay holds everyone's WebSocket, and the app talks to it only when something changes, so a quiet app and its database sleep while people stay connected. The relay keeps no data and never reads the app's database: the app tells it who is in which channel, what changed and for whom, and which sign-in sessions ended, and its changes service, [protobase-changes](https://github.com/PrototeamHQ/protobase-changes), follows the database for the pages' [live updates](/reference/live/), which reach pages over the relay alone. It works beside the app's own [channels](/reference/channels/), which stay as they are.

## Config

```ts
export default defineConfig(({ env }) => ({
  realtime: {
    relay: {
      url: env.RELAY_URL!,
      app: 'chat',
      apiKey: env.RELAY_API_KEY!,
      ticketKey: env.RELAY_TICKET_KEY!,
      channels: {
        conversations: {
          members: { resource: 'conversation_members', channel: 'conversation_id', user: 'user_id' },
          mentions: 'mentions',
          events: { ring: { schema: { type: 'object', properties: { call: { type: 'integer' } } }, maxBytes: 128, perSecond: 1, burst: 2 } },
        },
        rooms: {},
      },
      presence: { resource: 'presences', user: 'user_id', status: 'status', at: 'since', key: env.RELAY_PRESENCE_KEY! },
    },
  },
}))
```

| Key | |
| --- | --- |
| `url` | The relay's address as the app's server reaches it, `https://` or `http://`, such as `http://relay:4000` on a private network. The app sends its commands there. |
| `socketUrl` | Where pages connect to the relay's `/socket`, which [tickets](#tickets) name: a path on the app's own address, `/api/realtime/socket` by default, which a reverse proxy in front of the app passes to the relay (see [Behind a reverse proxy](#behind-a-reverse-proxy)), or a URL, such as `wss://relay.example.com/socket`, without a query or fragment. |
| `app` | The app's id on the relay: 1 to 64 of `a-z`, `0-9`, `_` and `-`. |
| `apiKey`, `ticketKey` | One of the app's API keys and one of its ticket keys on the relay, each at least 32 characters. |
| `channels` | The channel resources, by name. Each record of one is a channel, `<resource>/<key>`, named as its [record channel](/reference/channels/) is; the resource needs a key of one field. Without `channels`, each resource whose [conversation page](/reference/ui-config/#conversation-pages) has `members` is one, with that field as its members, when its changes are captured, such as with [`.live()`](/reference/live/), and its key is one field; views of one resource whose pages list members in different fields stop the server. An app with none has no channel resources: the relay then carries its live queries and `people` alone. |
| `channels.<resource>.members` | Where the channel's members come from: a resource whose records each put one person in one channel, with its relation field to the channel resource (`channel`) and its field of the person's user id (`user`); index both columns, as tickets read by the user and notices by the channel. Or `{ field }`, a JSON field of user ids on the channel record itself, as a conversation page's `members`, neither sensitive nor in `.history({ ignore })`, so its every change reaches the relay: Protobase keeps who is in each channel in its `realtime.members` table, so the app adds no index. With `organization: 'when-null'` beside `field`, a record whose field is null reaches every member of its tenant's organization instead (see [Organization-wide channels](#organization-wide-channels)). Without `members`, the channel is open: a channel of a public record, which tickets list when asked (see [Tickets](#tickets)). |
| `channels.<resource>.mentions` | A field of the records noticed on the channel that lists the user ids they mention, an array or one id, which [notices](#notices) carry. |
| `channels.<resource>.events` | The [events](#client-events) the channel's members may send each other, by name, each with its payload's `schema`, its `maxBytes` and the rate one person may send it at, `perSecond` in bursts of `burst`. |
| `notices` | `false`: no record change is [noticed](#notices) on the channels, which then carry their members' events, typing, calls and who is in them alone, and pages follow those records over [live queries](/reference/live/#over-the-relay), as they do the resources of no channel. A channel's `mentions` is then not checked against the captured resources. On by default. |
| `presence` | Turns on [presence](#presence): the app's own resource it is kept in, its fields of the person's user id (`user`), the status (`status`) and when it began (`at`), and the bearer token of the relay's reports (`key`), at least 32 characters, which defaults to [`PROTOBASE_REALTIME_RELAY_PRESENCE_KEY`](#from-the-platform). |
| `requestBytes` | The relay's request limit for the app, its `limits.request_bytes` in the apps file: 65536 by default, at most 524288. A join or leave goes in requests within it. A notice over it, or a join or leave of someone whose request alone is over it, which the relay would refuse, is dropped where it is queued and goes to the app's error reporter once. |

A person's ticket names their session of the app's own [sign-in](/reference/auth/), with its store in the app's own database, as the `auth` config puts it; an app without sign-in uses the relay for its visitors only (see [Apps without sign-in](#apps-without-sign-in)). A members resource's changes must be captured, so declare [`.live()`](/reference/live/) on it, and so must a channel resource's whose records list their members, or that has a tenant and a members resource; the relay hears of the changes of every resource whose changes are captured, such as a live one, that is a channel resource or has a relation field to one. [`protobase migration`](/reference/cli/#migration) writes the trigger that ends a deleted session's sockets, in the `relay` schema, after the auth store's steps when the same file writes them, so a new app's first migration sets up both. For channel records that list their members it also writes `realtime.members`, keyed by channel and indexed by person, the triggers on their tables that keep it as records are written, deleted, soft-deleted or truncated, and a fill from the records already there. It writes these for an app with `realtime.relay`, and for one with sign-in and a live resource, which the platform can move to the relay, from the project's snapshot as the relay module: `realtime.members` and the live revision column as numbered steps, the trigger and the functions that keep `realtime.members` at their versions, and each listed channel's triggers, written again when its table or fields change and dropped once it lists its members no more, with its rows. The server refuses to start while the [record of migrations](/guides/deploy/#the-record-of-migrations) lacks them. [`protobase migration baseline`](/reference/cli/#migration) records what an earlier version wrote, and a listed channel whose trigger it finds disabled, or missing on a partition, as one the next migration writes again. A partitioned channel table is kept too: Postgres puts the row trigger on each partition, the migration puts a truncate trigger on each partition it has when it is applied, and a truncated partition writes the resource's members again from the table, so its siblings keep theirs. <gap>A partition attached after its channel's triggers were written cannot keep its siblings' members when it is truncated because writing its truncate trigger again on attach is not implemented.</gap> Applying the migration fails for a partition, or a table in an inheritance tree, as a channel table. Writes made while the triggers do not fire, such as a restore with `session_replication_role = replica`, are not kept in `realtime.members` until its channel's triggers are written again.

For an existing app run `protobase migration`, commit the migration and its snapshot, then run `protobase migrate` before serving the new version. Relay step 2 adds `live_rev` to the auth store's `token_revision` table. With declared channel members, statement triggers on their tables and on the organization member table when present end the removed person's [live tokens](/reference/live/#live-tokens). Each partition of such a table has the triggers too, for statements that name it. When you create or attach a partition, run `select relay.cover_live_member_partitions()` in the same transaction, which writes the ones it lacks before anyone else can write to the partition. `protobase migrate` also writes missing ones, but a removal made before that through a statement naming the partition ends no live token. A notice already queued for a change made before the removal can still arrive. Live queries stop carrying row values from subsequent commits as soon as the removal commits.

[`protobase relay app`](/reference/cli/#relay-app) prints the app's entry for the relay's apps file, from this config, these variables and the app's `url`. Its `changes` names the relay's changes service, protobase-changes, whose [live queries](/reference/live/#over-the-relay) keep pages current: its config lists the app under the same id, as its tokens' `issuer`, with the app's database, the publication and slot it follows, and in `key_files` a file holding the key [`protobase relay changes-key`](/reference/cli/#relay-changes-key) prints. Without one, live joins get `changes_unavailable` and pages poll (see [What it takes](/reference/live/#what-it-takes)).

### Apps without sign-in

An app without its own sign-in has visitors only, and the relay serves them: a page of a visitor of the `anonymous` role takes a [ticket](#tickets) of an anonymous session, follows its [live](/reference/live/#over-the-relay) lists and records on that socket, and joins the open channels the config declares. `realtime.relay` needs no `channels` for this, and `PROTOBASE_REALTIME_RELAY_ENABLED=true` moves such an app when it has a live resource. No one can be a channel's member without sign-in, so a channel with `members` stops the server at start, and no conversation page gives one. The relay keeps nothing of such an app's people in its database: `protobase migration` writes no session trigger and no `realtime.members` for it, only `relay.live_access`, which ends its visitors' [live tokens](/reference/live/#when-the-access-rules-change) when a release changes the config, as it does for an app with sign-in.

### Organization-wide channels

A workspace chat keeps public and private channels in one resource: a public channel's `member_ids` is null, and everyone in the workspace reads it; a private one lists its members.

```ts
channels: { channels: { members: { field: 'member_ids', organization: 'when-null' } } }
```

With [organizations](/reference/auth/#organizations) on, `organization: 'when-null'` requires a [tenant](/reference/data-config/#resource) field. A SQL null reaches every member of that organization. An empty list reaches nobody. When the first channel starts reaching the organization, its members also join `people/<organization>` for [presence](#presence).

For **any tenant channel with declared members**, a person must belong to the channel's organization as well as being listed in its field or members resource. This applies even without `organization: 'when-null'`. Tickets and queued grants check the current membership. Someone who joins an organization joins its shared channels and any private channels that already list them. Someone who leaves it loses access to all these channels and its presence channel on their open sockets, even if their id remains on a private list. A channel without a tenant has no organization to check.

[`protobase migration`](/reference/cli/#migration) writes triggers on the organization member table while a tenant channel has declared members. Each statement that changes organization membership queues a `relay.send` job for each group of up to 1,000 people, in the same queue as [notices](#notices). A departure therefore precedes notices queued by later transactions. The relay keeps the departure in `relay.departures` until the move succeeds and earlier changes have been dispatched, so a shared channel moving to another organization can still remove departed members before its notice. Index the tenant column across all channel records, including private ones, for these moves. <gap>Truncating the organization member table ends live tokens but cannot move the open sockets out of channels because the relay's move trigger handles inserts, updates and deletes only.</gap>

With organizations off, the same `organization: 'when-null'` setting reaches the [app's people](/reference/auth/#people-directory) declared by `auth.people` or held in its pinned organization. A resource can omit `.tenant` in a fresh app. If it declares a tenant field, its app-wide channels are the ones in `authenticate.tenant`, or the ones without a tenant when that setting is absent. An app that kept an organization uses its pinned tenant. Index the records with null members, by the tenant when the resource has one, or by key otherwise. A private channel still requires an explicit membership.

Run `protobase migration` and `protobase migrate` to install the audience triggers. Installing them queues a check of retained sessions so open sockets pick up the current audience. A role, ban or pinned membership change queues an update of the person's channel access on their open sockets before later channel sends. People who gain access join their shared and private channels. Their presence appears when the relay next reports it, for example after a reload. People who lose access leave those channels and stop appearing online to others. The relay checks again after outstanding tickets expire.

A tenant-scoped channel with members also needs its own changes captured, for example with [`.live()`](/reference/live/). When a record enters or leaves the app's tenant, the relay updates its members' open connections.

Only workers configured with the relay claim these jobs. When retiring a relay, close the app's sockets on it before removing its relay configuration. Waiting jobs expire under the jobs system's 14-day retention, including jobs from triggers installed for a relay that the platform can enable later.

### From the platform

An app on a platform that runs the relay, Protobase Realtime, picks up its address and keys from the environment, so its config names only its channels:

| Variable | Default of |
| --- | --- |
| `PROTOBASE_REALTIME_RELAY_URL` | `url` |
| `PROTOBASE_REALTIME_RELAY_SOCKET_URL` | `socketUrl` |
| `PROTOBASE_REALTIME_RELAY_APP` | `app` |
| `PROTOBASE_REALTIME_RELAY_API_KEY` | `apiKey` |
| `PROTOBASE_REALTIME_RELAY_TICKET_KEY` | `ticketKey` |
| `PROTOBASE_REALTIME_RELAY_PRESENCE_KEY` | `presence.key` |

Each is a default on its own: a value in the config wins, and a key that neither sets stops the server at start, naming the key and its variable, except `socketUrl`, which is then `/api/realtime/socket`. Setting these turns nothing on: the relay stays off without `realtime.relay` in the config or the switch below.

`PROTOBASE_REALTIME_RELAY_ENABLED` is the platform's switch: `true` when its apps file carries the app's entry, `false`, or unset or empty, otherwise; any other value stops the server at start, naming it. A config with `realtime.relay` uses the relay whatever it says. `true` moves an app without `realtime.relay` too: one with sign-in and a live resource, with the channels its conversation pages with `members` give it, none without such a page, and typing where they type, so the app changes neither its config nor its tables, and one without sign-in that has a live resource, for its [visitors](#apps-without-sign-in). `true` for an app the relay cannot serve, one without a live resource, leaves the relay off: the server starts without it, its pages read what they show again every 30 seconds, and it says why once as it starts, so a platform can set the switch for every app. The serve runtime's image says it starts that way with its label `net.protobase.serve.relay-switch=tolerant`, which a platform reads with `docker image inspect` before it runs anything; an image without the label stops the server for such an app instead. <gap>A conversation page whose resource has no `.live()` cannot move to the relay with the switch because hearing who joins or leaves without capturing the resource's changes is not implemented.</gap> An app with sign-in moves once it runs a version whose `protobase migration` wrote `realtime.members`; until then `true` stops the server at start, naming the migration to write. While the switch is off, sign-outs still queue their `relay.close-sessions` jobs, which then finish at once.

[`protobase build`](/reference/cli/#the-manifest) writes the app's part of its apps file entry into the bundle's manifest, as `realtime`, for an app with `realtime.relay` or one the switch can move: its `client_events` and, with presence, the presence endpoint's path and `grace_seconds`, without the address, id or any key. A platform reads it from each build and completes the entry with the app's id, keys, origin and presence key, and the endpoint at the app's address.

```ts
export default defineConfig({
  realtime: { relay: { channels: { conversations: { members: { resource: 'conversation_members', channel: 'conversation_id', user: 'user_id' } } } } },
})
```

## Local development

[`protobase dev`](/reference/cli/#dev) runs a relay of its own, and the relay's changes service beside it, for an app the relay serves whose `realtime.relay` has no `url`: one with `realtime.relay` and `RELAY_URL` unset in `.env`, say, or one without `realtime.relay` that has a live resource, with sign-in or for its visitors. Local realtime then needs nothing installed and no second command. On first use it downloads the Protobase Realtime and protobase-changes builds for this machine from the releases the CLI pins, checks each against the sha256 the CLI pins for it, and caches them in `protobase/realtime/<version>/` and `protobase/changes/<version>/` of the user's cache folder (`XDG_CACHE_HOME` or `~/.cache` on Linux, `~/Library/Caches` on macOS, `%LOCALAPPDATA%` on Windows); each start checks the cached files again and downloads one anew when it no longer matches. An app the relay does not serve, or one whose relay has a `url`, downloads nothing. `PROTOBASE_REALTIME_BINARY` and `PROTOBASE_CHANGES_BINARY` run builds of your own instead, unchecked, such as on a machine without a release build or without the network, and `PROTOBASE_REALTIME_DOWNLOAD_URL` and `PROTOBASE_CHANGES_DOWNLOAD_URL` download the releases from a mirror that keeps their `v<version>/<asset>` paths.

<gap>`protobase dev` cannot download Realtime on Windows on Arm because a release build for it is not implemented.</gap>

It starts the relay on the first load that needs it, an edit that adds `realtime.relay` or a live resource included, on a port of `127.0.0.1` it picks when it starts, serving this one app with the dev server's origin, under the id `realtime.relay.app`, or `app` without `realtime.relay`, and gives the app its address. The dev server passes `/api/realtime/socket/` to it, WebSockets and server-sent events alike, as a reverse proxy does for a hosted app, so pages connect at `socketUrl`'s default; it passes no other path, so a `socketUrl` path other than the default stops `dev`, naming it, while a URL is yours to serve. The keys, the presence key included, are the config's when it sets them, and otherwise made anew for each `protobase dev`. An edit that changes the app's id or keys starts it again, one that sets a `url`, or leaves the relay nothing to serve, stops it, and it stops with `dev`. Its own messages, such as an apps file it refuses, show in the terminal. With a `url`, the app uses that relay and `dev` starts none, and the app's server takes what the config leaves out from [the platform's variables](#from-the-platform) as in production; set `socketUrl`, or `PROTOBASE_REALTIME_RELAY_SOCKET_URL`, to that relay's socket too, as the dev server passes `/api/realtime/socket/` to no relay then. For its own relay, `dev` reads none of them.

Before it starts the relay, `dev` starts protobase-changes on another port of `127.0.0.1`, following the app's `DATABASE_URL` with the app's live token key, and names it in the relay's apps file as the app's changes service, with a relay key it makes anew. The database needs `wal_level = logical`, which the PostgreSQL `dev` runs without a `DATABASE_URL` has, as does the `docker-compose.yml` of a project `create protobase` made, and a publication of every table, `protobase_changes`, which `dev` creates when it is missing, on Postgres 18 with its stored generated columns, which a [live table](/reference/live/) logging its old rows whole needs; Postgres then refuses an update or delete on a table without a primary key or replica identity, and `dev` says so once it created it. `dev` applies protobase-changes' own schema to the database, `changes.revocations` among it, as `protobase-changes --migrate` does, and follows the database through a replication slot of its own, `protobase_dev_<database>_<digest>`, named after the database `DATABASE_URL` reaches, which it drops when it stops or the service ends by itself, so a stopped `dev` holds back no write-ahead log; Postgres holds the slot of a service cut off until it notices, after `wal_sender_timeout`, and `dev` tries again meanwhile, as it does while the database is out of reach; one still held when `dev` stops it names, with the `pg_drop_replication_slot` that drops it. A database it cannot follow, such as one without logical replication, one whose user may not create the publication or one whose slot another connection holds, gets no changes service, and so does one whose schema protobase-changes cannot apply: `dev` says why once, and the relay runs without one, so pages read what they show again every 30 seconds. Each save checks such a database again, and `dev` follows it once it can. The service stops with the relay and starts again when the app's id, its ticket key or the database changes.

## Behind a reverse proxy

With `socketUrl`'s default, pages connect to the relay on the app's own address, so a reverse proxy in front of the app passes the relay's client routes to it, without their `/api/realtime` prefix, and nothing else of the relay:

- `/api/realtime/socket/websocket` to the relay's `/socket/websocket`: the WebSocket, so the proxy passes the `Upgrade` and `Connection` headers and keeps an idle connection open longer than the client's 30-second heartbeat.
- `/api/realtime/socket/sse` and `/api/realtime/socket/sse/<connection>` to `/socket/sse` and `/socket/sse/<connection>`: the server-sent events a page falls back to and the frames it sends on them, so the proxy streams responses without buffering them.

The app's commands, `/apps/<app>/…`, and the relay's `/health` stay off the app's address: the app's server reaches the relay at `url`, such as on a private network. The relay allows a page only from its app's `origins` in the apps file, its own address included.

## Tickets

A client connects to the relay with a ticket from `POST /api/relay/ticket`, with `{ "channels": [...] }`, optional, as JSON. The answer is `{ ticket, url, channels, expiresAt }`: the relay's socket address, `socketUrl`, which the client takes on the API's own address when it is a path, a ticket that connects once, within a minute, and the channels it lists, which the client joins. Every connection, a reconnect too, takes a new ticket.

- **Signed in:** the ticket names the person and the sign-in session they called with, so a device that connects makes no new session, and lists their channels from members resources and `realtime.members` subject to [organization membership](#organization-wide-channels), every [organization-wide](#organization-wide-channels) channel of each organization they are a member of with the `people/<organization>` channel of each such organization, and `people`, which every signed-in person has; [presence](#presence) is published on both. A caller without a session of the app or a personal access token, such as an outside app acting for the user, is refused with `403`; a session that ended with `401`.
- **Personal access tokens:** the ticket names the token's user and `personal-access-token:<id>`, and is live only (`live_only`): the socket follows [live queries](/reference/live/#over-the-relay) and nothing else, joins no channel, and its user does not show as online for it. It lists no channel, and one that asks for any is refused with `403`. Revoking the token, deleting its user or organization, or banning its user closes the socket. See [Following changes](/reference/personal-access-tokens/#following-changes).
- **Visitors:** with an `anonymous` role, a caller without a token gets a ticket of an anonymous session of its own, which receives and never sends. An [app without sign-in](#apps-without-sign-in) gives only these.
- **supabase-js callers:** in an app with API keys and [`supabaseApi`](/reference/supabase-rest/#turning-it-on) on, a request with the `apikey` header is admitted as `/api/sb/rest/v1` admits it: a person's access token from [`/api/sb/auth/v1`](/reference/auth/#supabase-js-and-supabasessr) gets a ticket of the sign-in session it names, the publishable key alone a visitor's, and the secret key, which is no one's, is refused with `403`.
- **Open channels:** both list the channels they ask for in `channels` of resources without `members` whose records are public: the `anonymous` role may read them, as `GET /api/v1/<resource>/<key>` decides it for a visitor. Someone's own access to a record never makes its channel open, so no one's access to one can end while their socket stays open. A channel there is none of, one whose record is not public and one of a resource with members are refused alike with `404`; a record only some people may read takes `members`. A ticket lists at most 200 channels (`400`, or `422` when the memberships are more).

## supabase-js topics

These channels need Protobase Realtime 0.2.3 or later, which opens them and takes receive-only members.

In an app with API keys and `supabaseApi` on, a page that connected to the relay with a [ticket](#tickets) of supabase-js's key and access token joins the channels of a Supabase Realtime topic through the app: `POST /api/sb/realtime/v1/relay/join` with `{ "topic": "room:1", "private": true }`, the `apikey` header and the access token, as `/api/sb/rest/v1` takes them. A visitor, with the publishable key alone, also sends `joinKey`, which a visitor's ticket answer carries beside the ticket, as proof of the anonymous session the ticket named. A topic is at most 244 bytes. Its channels are open on the relay, so any event goes and each socket keeps its presence there:

- **Public topics** always join, their broadcasts and presence on one channel, `sb:<topic>`.
- **Private topics** have their broadcasts on `sb-private:<topic>` and their presence on `sb-presence:<topic>`, apart from public ones as on Supabase. Each is joined as [Supabase Realtime Authorization](/reference/supabase-realtime/#private-topics-policies) decides it: the policies on `realtime.messages` must let the caller read that part, checked once, at the join, and one they may not send on joins to receive only. A part they may not read is taken off their sockets. A topic they may read nothing of, also on a database without `realtime.messages`, is refused with `403` and Supabase's message, `Unauthorized: You do not have permissions to read from this Channel topic: room:1`. A page joins again with each new access token, so a token that took access away takes the page off the channel.

The answer is `{ broadcast: { channel, read, write }, presence: { channel, read, write } }`: each part's channel, `null` when it was not joined, and what the caller may do there. The app adds the caller's sign-in session to the channels with the relay's `channels/add` before it answers, so the page joins them at once. The secret key, which is no one's, is refused with `403`.

## Tickets issued before a removal

Removing someone from a channel or organization takes the channel off their open sockets. When a channel's record moves to another organization, its listed people and those its members resource names who are not in that organization leave it before the move's notice, and the others join. <gap>An unused ticket issued before removal can still open a socket that receives channel notices for about a minute because the relay does not recheck its channel list at connection time.</gap> This does not restore access to row values through a revoked [live token](/reference/live/#live-tokens).

After the old tickets expire, one `relay.people-recheck` job per removal batch queues a second check in the same order as channel changes. It removes anyone who still lacks access and leaves anyone added back in the meantime. The check runs after 61 seconds, plus any delay in the queue or in reaching the relay.

## Notices

The [dispatch](/reference/events/) that turns each transaction's changes into events also hands them to the relay. In its own transaction it queues the commands for the batch as jobs of at most 512 KB each, on `relay.people-send` for apps configured with the app audience and on `relay.send` for other apps. A record of a channel resource is noticed on its own channel, and a record of a resource with a relation to one on the channel it points at, both where it was and where it moved. Each notice is one `change` event to the channel, the same bytes to every socket it reaches:

```json
{ "kind": "create", "resource": "messages", "key": "42", "channel": "conversations/7", "mentions": ["u2"] }
```

`kind` is `create`, `update`, `delete` or `undelete`. `mentions` is there with `mentions` set. A notice tells clients what changed, so they read only the records they show. It reaches every socket joined to its channel. Tickets and the `channels/add` and `channels/remove` commands keep membership on private channels. On an open channel, everyone joined to it hears the notice while the anonymous role reads its record as it stands at dispatch. The relay sends a notice once, however often the job sends it again.

Creating or undeleting a members record grants access on the person’s open sockets, and deleting or soft-deleting it closes their channel. Changes to a list of members on the channel record do the same, so people can join or leave without reconnecting. In apps without the app audience, grants go before the notice of that change and removals follow it. The person added, and no one else, also hears a `joined` event on `people` that names the channel, `{ "channel": "conversations/7" }`, so their pages join it. Commands go in commit order, one job at a time; while the relay is down, they wait and try again, once a minute at most. A join or leave of many people goes as several `channels/add` or `channels/remove` commands, in its place among the others, each request within `requestBytes`. A command the relay refuses, such as a notice over its size limit, goes to the app's error reporter and is passed over, except a removal: it holds back the commands after it, as a relay that is down does, until the relay takes it, such as once its `request_bytes` is raised, so no one who left hears them. A notice over `requestBytes`, or a join or leave of someone whose request alone is over it, is dropped as it is queued and reported then, once for each batch.

With an app audience, the batch applies its membership changes before publishing any record notices. <gap>When a private-channel member's access is withdrawn and their membership row is deleted in a later dispatch, their connected socket may still receive a notice containing a record key and any mention IDs for a change made while they were a member, until the removal reaches the relay through the same queue.</gap>

With `notices: false`, the dispatch queues no notices. Members still join and leave channels.

Once an open channel's record stops being public, its notices stop, and a new ticket refuses it. <gap>Sockets that joined an open channel stay joined after its record stops being public, hearing nothing of it, until they reconnect, because closing a channel on every socket is not implemented.</gap>

## Sessions

When a sign-in session ends, its sockets close: a trigger on the sessions table queues a `relay.close-sessions` job in the deleting transaction, for a sign-out, a revoke, a ban, a newer sign-in in the same browser or a delete in SQL alike, and the job tells the relay to close them. The same trigger ends the session's [live tokens](/reference/live/#live-tokens) through `changes.revocations`. A ticket also queues a `relay.session-expiry` job for its session's expiry, once for each session: it closes the session's sockets once the session expired, and waits for the new expiry of one that was extended meanwhile. The person's other sessions stay connected. The relay itself keeps no timers.

## Presence

With `presence`, the relay reports who comes online, goes away and goes offline, combined over their devices, and the app keeps it in a resource of its own, one record per person:

```ts
export const presences = resource('presences')
  .fields({ user_id: f.text(), status: f.enum(['online', 'away', 'offline']), since: f.timestamp() })
  .primaryKey((r) => r.user_id)
  .live()
  .events((e) => [e.updated('wentOffline', { when: 'status = "offline"' })])
```

The resource is keyed by its user field, its status field is text or an enum of `online`, `away` and `offline`, and its `at` field a timestamp; its changes must be captured, such as with [`.live()`](/reference/live/). The server refuses to start otherwise. Protobase adds no table of its own.

Only the relay writes the records, so give no role `presences.create`, `presences.update` or `presences.delete`: whoever may write one can set anyone's presence and raise its events. A role that reads the resource reads the presence of everyone its rows allow, which can reach further than `people` does, so grant `presences.read` no wider than that.

The relay posts its reports to `POST /api/relay/presence` with the presence key as its bearer token, never a sign-in; the [apps file entry](/reference/cli/#relay-app) names the address. A report holds at most 500 changes, each a person's status and when it began. The app writes them in one statement, which replaces a record's status only with one that began later, and answers `204`: a report the relay sends again, or one that arrives late, changes nothing. A report with a missing or wrong key is refused with `401` before its body is read. To change the key, change it in the config, or `PROTOBASE_REALTIME_RELAY_PRESENCE_KEY`, and in the apps file; the relay sends a refused report again, waiting up to a minute between tries, until the app takes it, so no change is lost. When the relay restarted, which a report says with its start time, everyone it has not reported since and who is not offline yet is set offline as of that start, once in each server process for each start; the relay sends no report until someone's status changes, so this waits for the first one.

Each write goes through the resource's table, so its changes raise the resource's [events](/reference/events/), [webhooks](/reference/webhooks/) and [workflows](/reference/workflows/) as any other record's do, such as a workflow on `presences.wentOffline`. An offline report raises its event once.

Each change of a person's presence is also published as a `presence_changed` event, the same bytes to everyone who shares a channel with them, themselves included. For each organization of theirs with an [organization-wide](#organization-wide-channels) channel it is published once on that organization's `people/<organization>` channel, naming no one, so its cost does not grow with the organization's members. To the people who share a channel with members with them, as the members tables and `realtime.members` hold it at dispatch, read for the whole batch in one query, it is published on `people`, naming them in lists of at most 1,000:

```json
{ "user": "u1", "status": "offline", "at": "2026-11-21T10:00:00.000Z" }
```

With organizations off and an audience declared or pinned, the relay publishes each eligible person's presence once to the app's people, even in an app without an app-wide message channel. A person who shares no channel while organizations are on is published to no one. A record that starts reaching an organization, such as its first organization-wide channel, adds every member of the organization to `people/<organization>` too, those it listed already included, before the channel, and they hear `joined` of it, so their open sockets hear presence there without a new ticket. Since `people/<organization>` is the name of an organization's presence channel, no channel resource may be named `people`: the server refuses to start otherwise. The admin app shows it in the sidebar and on the members page (see [Pages](#pages)).

## Client events

A channel resource's `events` say what its signed-in members may send each other on its channels through the relay, such as a call ringing; the relay refuses any other event there with `event_not_allowed`, and a payload outside its schema or size, or sent more often than its rate, likewise. A conversation page with `typing` declares `typing` on its resource itself (see [Pages](#pages)). Each event takes:

| Key | |
| --- | --- |
| `schema` | The payload's JSON schema, draft 2020-12 unless it names another; it may load no other document. |
| `maxBytes` | The payload's largest size in bytes, 1 to 65536. |
| `perSecond`, `burst` | How often one person may send it a second, over all their sockets, and how many at once: positive, `burst` a whole number. |

An event's name is 1 to 64 bytes and none of `heartbeat`, `interest`, `presence`, `client_event` and `phx_*`, which the relay keeps for itself; the server refuses to start otherwise. The relay checks the schemas when it reads its apps file. Visitors send nothing. A page sends one with [`client.relay.send`](#from-code), and the others hear it with `from`, the channel and the time the relay stamps on it. <gap>The config cannot declare direct events, which `client.relay.direct` sends to a person, because declaring direct client events is not implemented, so the relay's apps file declares them by hand.</gap>

## Pages

With `realtime.relay`, the admin app follows the relay for someone signed in, on one socket per page, and `/meta` names the resources whose changes the relay notices:

- **Live updates:** the lists, records and counts of those resources are read again as the relay notices their changes, new, edited and deleted records alike, and the other `.live()` resources over [live queries](/reference/live/#over-the-relay) of the [change feed](/integrate/change-feed/) on the same socket. While a [conversation page](/reference/ui-config/#conversation-pages) is open, only its own channel's notices read it again; the notices of other channels only move the [unread marks](/reference/sidebar/#typing-and-unread-from-the-relay). After the socket was down, everything shown is read again once.
- **Typing:** a conversation page with `typing` says who else types, above its box and in a thread's box, and tells the others while the reader types, as `typing` events on the record's relay channel. Without the relay, it goes over the record's own [channel](/reference/channels/) instead. A sidebar group with [`typing`](/reference/sidebar/#typing-and-unread-from-the-relay) says "typing…" beside a record someone types in, wherever the reader is.
- **Calls:** a [call mark](/reference/calls/#a-records-call), such as a conversation page's with `call`, reads the record's calls again whenever the app says on the record's relay channel that they changed, with a `calls` event to the channel's members, and each time its socket joins the channel. The event carries no calls, since being a channel's member does not mean reading its record: the page reads them from `GET /api/v1/<resource>/<key>:calls`, which checks that. The page joins no record [channel](/reference/channels/) for it. A record of any other resource, a channel resource without members included, gets no such event: its page follows its calls on its record channel, as without the relay. `/meta`'s `relay.calls` names the resources whose calls the relay carries.
- **Unread:** a sidebar group with [`unread`](/reference/sidebar/#typing-and-unread-from-the-relay) counts each conversation's unread messages once, then adds the relay's notices without reading.
- **Presence:** the page tells the relay the person is away while it is hidden and online once it shows; a page that shows again, or a device back online, connects again at once. With [presence](#presence), `/meta` names its resource and fields, never its key, and the sidebar's person marks, the members page and a conversation's members title show who is online, away or offline: the page reads the records of the people it shows, up to 100 in one request, those it shows later as they appear, everyone shown again after the socket was down, and applies each `presence_changed` as it comes, keeping a status only over one that began earlier. The `presence_changed` events reach everyone who shares a channel with the person, whatever their role reads, but the reads go through the reader's role: someone whose record it may not read shows no presence until their next change comes, so grant `presences.read` to the people who see each other. An app's own [`presence` hook](/reference/status/#in-the-app) goes over it.

A conversation page with `typing` declares the event on its resource's channels: `protobase relay app` prints it in the apps file entry, and the relay `protobase dev` runs takes it too. A page sends `{ typing, thread }`, `thread` the key of the thread's first message or null, at most 256 bytes, 2 a second in bursts of 4. A `typing` the resource declares in its own `events` takes its place.

With the relay, a conversation page's `typing` needs its resource among `channels`: the server refuses to start otherwise.

A page joins a channel the person is added to while it is open, such as a new direct message, as it hears `joined`, and reads again what it shows once, so a sidebar group lists the conversation with who types and its unread count at once. <gap>An unread count also counts the reader's own messages sent from another device or tab, until they open the conversation, because notices do not name who made the change.</gap>

### From code

`client.relay` follows the relay from any page or app with `@protobase/client`:

```ts
const stop = client.relay.follow({
  onNotice: (notice) => {}, // { kind, resource, key, channel, mentions? }
  onEvent: (event) => {}, // { event, payload, from: { user, connection }, at, channel } or, direct, { ..., to }
  onResync: () => {}, // connected again after a drop: read again what is shown
  onStatus: (status) => {}, // 'connecting', 'open' or 'ended'
  onJoined: (channel) => {}, // joined a channel the person was added to: read again what is shown
})
await client.relay.send('conversations/7', 'typing', { typing: true })
await client.relay.direct('u2', 'ring', { call: 12 })
client.relay.view('conversations/7', ['thread:3'])
client.relay.presence('away')
```

| | |
| --- | --- |
| `follow(handlers)` | Hears every notice and event until the returned function is called. The first follower opens the socket and the last closes it. The socket connects with a fresh ticket each time, joins the relay's own topic and every channel the ticket lists, and each channel a `joined` event names, telling `onJoined` once it joined it, and connects again after a pause that grows with each failure, up to 30 seconds; an app that refuses a ticket with a client error, such as for a session that ended, ends it (`ended`), as does a relay that closes it with code 1000. It tries a WebSocket first: when that fails before it opened, or does not open within 2.5 seconds, as on a network that blocks WebSockets, and none opened before, it connects over the relay's server-sent events at once instead, and stays on them until the page loads again. |
| `send(channel, event, payload)` | Sends a declared event to the channel's other sockets. Rejects with a `RelayRefusal` and the relay's reason, such as `rate_limited` or `event_not_allowed`, or `not_joined`. |
| `direct(to, event, payload)` | Sends a declared direct event to every device of a person who shares a channel with the sender. |
| `join(channel, onJoin?)` | Joins a channel the ticket did not list, such as one the person joined since, and again after each reconnect until the returned function is called. The socket stays in the channel until it next connects. `onJoin` is called each time the socket joins the channel until then, listed by the ticket or not, such as after a reconnect, so the caller reads again what went by unheard. |
| `view(channel, keys)` | Says which keys the page views in the channel, so the app's publishes about other keys pass it by; `undefined` views everything. |
| `presence(status)` | `away` or `online`, as the relay combines it over the person's devices. |
| `reconnect()` | Connects at once when the socket is down and waiting to try again. |
| `joined(channel)`, `status()` | Whether the socket joined a channel, and the connection's status. |

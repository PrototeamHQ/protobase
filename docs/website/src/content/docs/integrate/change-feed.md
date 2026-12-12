---
title: Change feed
description: Follow every committed change of a live resource from the database's write-ahead log, on a page or in a backend that copies records elsewhere, resuming by cursor.
---

The change feed is every committed change of the app's database, read from its write-ahead log (WAL) by [protobase-changes](https://github.com/PrototeamHQ/protobase-changes), the open source changes service, and delivered over the [relay](/reference/realtime-relay/). A page, or a backend with an API key, reads a resource with `Prefer: live`, joins a live query on the relay with the token that read gives, and hears each change after it, with a cursor to resume from. Nothing in the app writes for it: no trigger, no outbox and no job per change.

The examples below each do one job and explain the feed as they go; [How it works](#how-it-works) has the details they rely on.

## Log every change from a backend

A backend follows the app with a [personal access token](/reference/personal-access-tokens/#following-changes), the API key a person makes on their account page, and sees what that person may read. This logs every change of customers and orders, in Node or Bun:

```ts
import { createClient } from '@protobase/client'

// The client sends the key as a bearer token, for reads and for the relay's ticket alike
const client = createClient({ baseUrl: 'https://shop.example.com/api/v1', token: async () => process.env.SHOP_API_KEY })

// Each change names its resource, the record's key and what happened, such as
// { resource: 'orders', key: '42', operation: 'update' }, never the record's values
client.relay.live({ resources: ['customers', 'orders'], onChanges: (changes) => console.log(changes) })
```

The client reads a new live token every hour and resumes after the last change it heard. Revoking the key ends its live queries at once, and the client then stops.

## React to changes on a page

A page keeps a list of open orders current. `client.relay.live` holds one live query per resource on the relay's one socket, which every follower on the page shares:

```ts
import { createClient } from '@protobase/client'

// On a page, the client calls the API as the signed-in person, with their session
const client = createClient({ baseUrl: '/api/v1' })

const show = async () => {
  const { items } = await client.list('orders', { filter: 'status = "open"' })
  render(items)
}

const stop = client.relay.live({
  resources: ['orders'],
  // Which records changed, by key and operation, never their values: read again what the page shows,
  // through the API, so the person's access applies to what they see
  onChanges: () => void show(),
  // Changes went by unheard, or the person's access changed: read everything again
  onResync: () => void show(),
})

await show()
```

For each resource the client reads a token of every record the person may read, `GET /api/v1/orders?limit=1` with `Prefer: live`, and joins `live:orders` with it. It keeps the cursor of the last change, and joins again after it when the token expires or the socket comes back, so nothing in between is missed; while it cannot keep a resource live, it reads it again every 30 seconds instead. The admin app does all this for every `.live()` resource by itself (see [Over the relay](/reference/live/#over-the-relay)).

## Keep a second database in step with one resource

A backend keeps a copy of `orders` in another Postgres database, as JSON by key, for reports that must not load the app's database. It speaks the relay's [Phoenix V2 frames](https://github.com/PrototeamHQ/protobase-realtime#live-queries) itself, with an API key, so it holds the cursor and keeps it across its own restarts:

```ts
import pg from 'pg'

// create table orders_copy (id text primary key, record jsonb not null);
// create table sync_cursors (topic text primary key, cursor text);
const copy = new pg.Pool({ connectionString: process.env.COPY_DATABASE_URL })
const app = process.env.APP_URL! // such as https://shop.example.com

// A personal access token of a sync user of its own, whose role reads what it copies
const authorization = `Bearer ${process.env.SYNC_API_KEY}`
const get = (path: string, headers: Record<string, string> = {}) => fetch(`${app}/api/v1/${path}`, { headers: { authorization, ...headers } })

// A token of every order the sync user reads. A filter here, such as one tenant's, follows that slice alone
const liveToken = async (resource: string) => (await get(`${resource}?page_size=1`, { prefer: 'live' })).headers.get('protobase-live')!

const savedCursor = async (topic: string) => (await copy.query('select cursor from sync_cursors where topic = $1', [topic])).rows[0]?.cursor as string | undefined
const saveCursor = (topic: string, cursor: string | null) =>
  copy.query('insert into sync_cursors values ($1, $2) on conflict (topic) do update set cursor = $2', [topic, cursor])

const upsert = (items: { id: string }[]) =>
  Promise.all(items.map((item) => copy.query('insert into orders_copy values ($1, $2) on conflict (id) do update set record = $2', [String(item.id), item])))

const copyAll = async () => {
  let page = ''
  do {
    const { items, next_page_token } = await (await get(`orders?page_size=500${page && `&page_token=${page}`}`)).json()
    await upsert(items)
    page = next_page_token
  } while (page)
}

// A change names the row by key: read the record as it stands now, so applying a change twice does no harm
const apply = async (changes: { operation: string; key: Record<string, string> }[]) => {
  for (const { operation, key } of changes) {
    if (operation === 'truncate') return copyAll()
    const answer = await get(`orders/${encodeURIComponent(key.id!)}`)
    // Deleted, or no longer readable by the sync user
    if (answer.status === 404) await copy.query('delete from orders_copy where id = $1', [key.id])
    else await upsert([await answer.json()])
  }
}

const follow = async () => {
  // A ticket connects once, within a minute: take a new one for every connection. A key's ticket only follows live queries
  const ticketAnswer = await fetch(`${app}/api/relay/ticket`, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: '{}' })
  const { ticket, url } = await ticketAnswer.json()
  const socket = new WebSocket(`${url}/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`)
  let ref = 0
  let stopped = false
  const send = (joinRef: string | null, topic: string, event: string, payload: object) => socket.send(JSON.stringify([joinRef, String(++ref), topic, event, payload]))

  const join = async () => {
    // The token comes first: its snapshot is older than the copy, so the feed brings every change the copy may miss
    const live = await liveToken('orders')
    const cursor = await savedCursor('live:orders')
    if (!cursor) await copyAll()
    send('1', 'live:orders', 'phx_join', { live, ...(cursor && { cursor }) })
  }

  const heartbeat = setInterval(() => send(null, 'phoenix', 'heartbeat', {}), 30_000)
  socket.onopen = () => void join()
  socket.onclose = () => {
    clearInterval(heartbeat)
    // Connect again, with a new ticket, and join after the saved cursor
    if (!stopped) setTimeout(follow, 5_000)
  }

  // One frame at a time, in order: the next waits until the one before is applied and its cursor saved
  let applying = Promise.resolve()
  socket.onmessage = ({ data }) => {
    applying = applying.then(async () => {
      const [, , topic, event, payload] = JSON.parse(data)
      if (topic !== 'live:orders') return
      if (event === 'change') {
        await apply(payload.changes)
        return void (await saveCursor(topic, payload.cursor))
      }
      if (event !== 'phx_close') return
      // The key was revoked, or its user banned or deleted: follow again only with a new key
      if (payload.reason === 'revoked') {
        stopped = true
        return socket.close()
      }
      // `expired`: join with a fresh token after the cursor. `gap` or `refused`: the changes after the cursor are
      // not all there any more, so copy everything again
      if (payload.reason !== 'expired') await saveCursor(topic, null)
      await join()
    })
  }
}

await follow()
```

Copying orders filtered by a tenant, a soft delete or a filter takes `REPLICA IDENTITY FULL` on the table, or their deletes do not come (see [Which changes come](#which-changes-come)).

## Follow several tables from a backend

A backend that sends new and changed orders and customers to a search index joins one live query per resource on the same socket. Each topic has its own token and its own cursor. This builds on `authorization`, `get`, `liveToken`, `savedCursor` and `saveCursor` of the example before:

```ts
const resources = ['orders', 'customers']
// The search index's own write: a record to index, or undefined to drop it
const searchIndex = async (resource: string, key: string, record?: object) => { /* ... */ }
// A record's address key: its key's values, each encoded, joined by commas
const addressKey = (key: Record<string, string>) => Object.values(key).map(encodeURIComponent).join(',')

const follow = async () => {
  const ticketAnswer = await fetch(`${app}/api/relay/ticket`, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: '{}' })
  const { ticket, url } = await ticketAnswer.json()
  const socket = new WebSocket(`${url}/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`)
  let ref = 0
  const send = (joinRef: string | null, topic: string, event: string, payload: object) => socket.send(JSON.stringify([joinRef, String(++ref), topic, event, payload]))

  // One topic per resource, each joined with a token of that resource; the join ref tells their frames apart too
  const join = async (resource: string) => {
    const topic = `live:${resource}`
    const live = await liveToken(resource)
    const cursor = await savedCursor(topic)
    send(topic, topic, 'phx_join', { live, ...(cursor && { cursor }) })
  }

  const heartbeat = setInterval(() => send(null, 'phoenix', 'heartbeat', {}), 30_000)
  socket.onopen = () => resources.forEach((resource) => void join(resource))
  socket.onclose = () => {
    clearInterval(heartbeat)
    setTimeout(follow, 5_000)
  }

  let applying = Promise.resolve()
  socket.onmessage = ({ data }) => {
    applying = applying.then(async () => {
      const [, , topic, event, payload] = JSON.parse(data)
      const resource = topic.slice('live:'.length)
      if (!resources.includes(resource)) return
      if (event === 'change') {
        for (const { operation, key } of payload.changes) {
          const answer = operation === 'delete' ? undefined : await get(`${resource}/${addressKey(key)}`)
          await searchIndex(resource, addressKey(key), answer?.ok ? await answer.json() : undefined)
        }
        return void (await saveCursor(topic, payload.cursor))
      }
      // Each topic ends on its own: one whose token expired joins again while the others go on
      if (event === 'phx_close' && payload.reason !== 'revoked') {
        if (payload.reason !== 'expired') await saveCursor(topic, null)
        await join(resource)
      }
    })
  }
}

await follow()
```

A socket holds at most 100 live topics, and joins at most 10 a second in bursts of 100.

## How it works

The app decides access, the relay holds the sockets, and the changes service reads the WAL and matches:

1. A read with `Prefer: live` gives a live token in `Protobase-Live`: the read's conditions on the row alone, its fields and its `pg_current_snapshot()`, sealed and bound to the reader's sign-in session or API key (see [Live tokens](/reference/live/#live-tokens)). No `Preference-Applied: live` means the read gives none, such as for a filter the change stream cannot match.
2. The client connects to the relay with a [ticket](/reference/realtime-relay/#tickets), `POST /api/relay/ticket`, at `<url>/websocket?vsn=2.0.0&ticket=<ticket>`, sends a heartbeat every 30 seconds, and joins a topic of its own named `live:<something>` with the token, and with a `cursor` beside it to resume.
3. The relay checks the token and registers the live query with the app's changes service, from the token's snapshot or after the cursor.
4. Each committed transaction with a change the query matches comes back on the topic as one `change` frame, with a cursor to resume after it.

The changes service only matches the plain conditions the token holds; it never evaluates the app's access rules. What a token covers is what the reader's role reads, the same tenant, row filters and fields, and a role or membership change does not change a token already issued: [`live.refresh({ user })`](/reference/live/#refreshing-access) has the person's clients read again for new tokens.

### Which changes come

```json
[null, null, "live:orders", "change", { "id": "Zk3...", "cursor": "6i0cBOQCb9Jo...", "changes": [
  { "resource": "orders", "operation": "update", "key": { "id": "42" }, "new": { "status": "paid" },
    "subscriptions": [{ "id": 0, "effect": "update" }] }] }]
```

| Key | |
| --- | --- |
| `cursor` | Where the query resumes after this transaction. Keep it once the frame's changes are applied. |
| `changes` | In commit order: `resource`, the table, `operation`, `insert`, `update`, `delete` or `truncate`, `key`, the key's columns and values, and `subscriptions`, each with its `effect`: `enter` when the row meets the token's conditions now and did not before, `update` when it still does, and `leave` when it no longer does or was deleted. |
| `new`, `old` | Some of the row's values as the write-ahead log states them, in Postgres' text format; a large value an update left unchanged is left out. Read the record through the API for its values as the app shows them. |

A frame can come again, when a join after an older cursor sends it again, so applying it must be safe to repeat, as reading the record again is.

The old row decides `enter` and `leave`, and under a table's default replica identity the WAL holds only its key. A token whose conditions read other columns, such as a tenant, a soft delete or a filter, then hears an update that keeps the row in as `update`, and does not hear an update that takes it out or a delete at all. Give such a table `REPLICA IDENTITY FULL` to hear them. <gap>Under the default replica identity, a token with conditions outside the key cannot hear an update that takes a row out or a delete because looking up the old row is not implemented.</gap>

### Resuming

The cursor is the consumer's to keep, and nothing is acknowledged: a join with the last cursor gets every matching transaction after it, also after the consumer itself restarted. A topic ends in one of these ways:

| The consumer gets | It means | Then |
| --- | --- | --- |
| `phx_close` `{"reason": "expired"}` | The token's expiry passed, an hour after it was read at most. | Read a fresh token and join with it and the last cursor. |
| `phx_close` `{"reason": "gap"}` | The changes service no longer holds every transaction after the cursor, or the query fell that far behind. | Read again from a new token, and join with it and no cursor. |
| `phx_close` `{"reason": "revoked"}` | The token's session ended, such as by a sign-out or a ban, or its API key was revoked. | Sign in again, or follow with a new key. |
| `phx_close` `{"reason": "refused"}` | The service refused the registration, such as for a cursor that does not open. | As for `gap`. |
| `phx_error` | The relay lost the changes service. | Nothing: the relay registers the query again after its last cursor once the service is back. |
| The socket closes | | Connect again with a new ticket, and join with a fresh token and the last cursor. |

The service holds the latest transactions in memory, as many as its `tail_transactions` setting, and a cursor resumes only within them: a consumer that stays away longer, or a service that restarted or had its replication slot created again, ends in `gap`. <gap>A cursor older than the changes service's in-memory tail cannot resume because replay from its archive is not implemented.</gap>

## Setting it up

The feed takes the app with the relay, and a changes service beside the relay that reads the app's database:

- **Postgres:** `wal_level = logical`, which takes a restart, a role with `REPLICATION` for the service, and a publication of all tables, as the service's [Postgres requirements](https://github.com/PrototeamHQ/protobase-changes#postgres-requirements) say. Once it exists, Postgres refuses an update or delete on a table without a primary key or another replica identity.
- **The changes service:** an entry for the app's database in its [configuration](https://github.com/PrototeamHQ/protobase-changes#configuration), with `relay_key_files` naming the key the relay connects with, and `protobase-changes --config changes.json --migrate` at each update, before the new version starts, which creates `changes.revocations` in the app's database. Protobase writes no migration for that table, and a read gives no live token while it is missing, since no sign-out would end the token.
- **The relay:** the app's entry in the relay's [apps file](https://github.com/PrototeamHQ/protobase-realtime#apps-file), as [`protobase relay app`](/reference/cli/#relay-app) prints it, with `changes` added, the id of the service in the file's own `changes` list, which gives the service's `/relay` address and the relay key. Without it, a live join is refused with `changes_unavailable`.
- **The app:** [`realtime.relay`](/reference/realtime-relay/#config) with its sign-in, and `.live()` on each resource to follow.

### Locally

`protobase dev` runs a relay of its own, which has no changes service, so its pages poll instead. <gap>`protobase dev` cannot run the change feed with its own relay because running a changes service beside it is not implemented.</gap> To try the feed locally, run the three yourself, each as a plain process:

1. A Postgres of the app's with `wal_level = logical`, the publication and a replication role.
2. [protobase-changes](https://github.com/PrototeamHQ/protobase-changes#self-hosting) from its release binary, after `--migrate`.
3. [protobase-realtime](https://github.com/PrototeamHQ/protobase-realtime) from its release binary, with an apps file holding the entry above and `http://localhost:<port>` among its origins.

Then set `RELAY_URL` and the keys in `.env`, and `socketUrl`, or `PROTOBASE_REALTIME_RELAY_SOCKET_URL`, to that relay's socket, such as `ws://127.0.0.1:4000/socket`: with a `url`, `protobase dev` uses that relay and passes no socket to it (see [Local development](/reference/realtime-relay/#local-development)).

### Self-hosted

The same three run beside the app in production: the relay's client routes behind the app's reverse proxy (see [Behind a reverse proxy](/reference/realtime-relay/#behind-a-reverse-proxy)), and the changes service where the relay reaches it, such as on a private network. Run `--migrate` of the changes service at each update with the app's own migrations. A changes service that is down loses nothing: Postgres keeps the WAL for its slot up to `max_slot_wal_keep_size`, live pages poll meanwhile, and the relay registers their queries again once it is back.

## Not reachable yet

The changes service serves more than live queries, which an app cannot use yet:

- <gap>A backend cannot pull an app's changes from the changes service (`GET /apps/<app>/changes`, over a WebSocket, server-sent events or long polling) because issuing a token for it, with a `payload` such as `raw` and the service's issuer, is not implemented.</gap>
- <gap>The app cannot hand its changes to webhooks or functions through the changes service because putting its destinations there is not implemented.</gap> The app's own [webhooks](/reference/webhooks/) and [events](/reference/events/) go through its outbox instead.
- <gap>The app cannot read the changes service's archive, such as for record history, because reading it is not implemented.</gap> Whoever runs the service may still keep one, as its [Archive](https://github.com/PrototeamHQ/protobase-changes#archive) section says, and the bundle's [change model](/reference/cli/#the-manifest) names which table holds which resource.

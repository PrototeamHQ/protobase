---
title: Change feed
description: Follow every committed change of a live resource from the database's write-ahead log, on a page or in a backend that copies records elsewhere, resuming by cursor.
---

The change feed is every committed change of the app's database, read from its write-ahead log (WAL) by [protobase-changes](https://github.com/PrototeamHQ/protobase-changes), the open source changes service. It follows one logical replication slot per app database, matches each changed row against the conditions of the [live tokens](/reference/live/#live-tokens) the app issued, and gives each match a cursor to resume after. Nothing in the app writes for it: no trigger, no outbox and no job per change.

:::caution[In development]
Live queries reach the feed through the [relay](/reference/realtime-relay/) only, from pages and from a backend signed in as a person. The service's own pull endpoints, destinations and archive are not reachable from an app yet (see [Not reachable yet](#not-reachable-yet)).
:::

## How it fits together

The app decides access, the relay holds the sockets, and the changes service reads the WAL and matches:

1. A read with `Prefer: live` gives a live token in `Protobase-Live`: the read's conditions on the row alone, its fields and its `pg_current_snapshot()`, bound to the reader's sign-in session (see [Live tokens](/reference/live/#live-tokens)).
2. A client connects to the relay with a [ticket](/reference/realtime-relay/#tickets) and joins a topic of its own named `live:<something>` with that token.
3. The relay checks the token and registers the live query with the app's changes service, from the token's snapshot, or after a cursor the join gives.
4. Each committed transaction with a change the query matches comes back on the topic as one `change` frame, with a cursor to resume after it.

The changes service only matches the plain conditions the token holds; it never evaluates the app's access rules. A role or membership change does not change a token already issued: [`live.refresh({ user })`](/reference/live/#refreshing-access) has the person's clients read again for new tokens.

## Setting it up

The feed needs the relay with a changes service beside it:

- **Postgres:** `wal_level = logical`, a role with `REPLICATION` for the service, and a publication of all tables, as the service's [Postgres requirements](https://github.com/PrototeamHQ/protobase-changes#postgres-requirements) say. Once it exists, Postgres refuses an update or delete on a table without a primary key or another replica identity.
- **The changes service:** an entry for the app database in its config, and `protobase-changes --config changes.json --migrate` at each update, which creates `changes.revocations` in the app's database. Protobase writes no migration for that table, and a read gives no live token while it is missing, since no sign-out would end the token.
- **The relay:** the app's entry in the relay's apps file names the service with `changes`, and the file lists the service's `/relay` address and key. [`protobase relay app`](/reference/cli/#relay-app) prints no `changes`, so add it to the entry. Without it, a live join is refused with `changes_unavailable`.
- **The app:** [`realtime.relay`](/reference/realtime-relay/#config) with its sign-in, and `.live()` on each resource to follow.

Pages under `protobase dev` poll instead. <gap>`protobase dev` cannot serve the change feed because running a changes service beside its relay is not implemented.</gap>

## On pages

The admin app follows its `.live()` resources over the feed by itself, and [`client.relay.live({ resources, polled?, onChanges, onResync })`](/reference/live/#over-the-relay) does the same from code. For each resource it reads a token of every record the caller may read, `GET /api/v1/<resource>?limit=1` with `Prefer: live`, joins `live:<resource>`, and tells `onChanges` which records changed, by resource, key and operation, never their values. The page reads what it shows again through the API, as its user. The client keeps the cursor of the last change it heard, and joins again after it when the token expires or the socket connects again, so nothing in between is missed; a resource it cannot keep live is polled every 30 seconds instead.

## In a backend

A backend that keeps another store in step with the app, such as an export to a warehouse, a search index or a copy of one resource in another database, follows the feed over the relay the same way a page does, with the relay's [Phoenix V2 frames](https://github.com/PrototeamHQ/protobase-realtime#live-queries) and its own cursor.

### A session to follow with

Live tokens and tickets are for a person's sign-in session, so the backend signs in as a person of its own, such as a sync user whose role reads what it copies, and keeps that session. `GET /api/auth/token` gives the session's bearer token for the API, short-lived, so it asks again as it expires. What the token covers is what the session's role reads: the same tenant, row filters and fields. A slice, such as one tenant or one status, is a read with that filter: `GET /api/v1/orders?filter=status = "open"` with `Prefer: live` gives a token of the open orders alone.

<gap>An API key or a personal access token cannot follow the change feed because live tokens and tickets for a caller without a sign-in session are not implemented.</gap>

### Connecting

1. `GET /api/v1/<resource>?page_size=1` with `Prefer: live` and the bearer token: the live token is in `Protobase-Live`. No `Preference-Applied: live` means the read gives none, as [Live tokens](/reference/live/#live-tokens) lists.
2. `POST /api/relay/ticket` with the bearer token: `{ ticket, url }`, a ticket that connects once within a minute.
3. Open a WebSocket to `<url>/websocket?vsn=2.0.0&ticket=<ticket>`, and send `[null, "<ref>", "phoenix", "heartbeat", {}]` every 30 seconds.
4. Join: `["1", "1", "live:orders", "phx_join", { "live": "<token>" }]`, with `"cursor": "<cursor>"` beside the token to resume.

### Changes

Each committed transaction with a matching change comes as one frame:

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

The old row decides `enter` and `leave`, and under a table's default replica identity the WAL holds only its key. A token whose conditions read other columns, such as a tenant, a soft delete or a filter, then hears an update that keeps the row in as `update`, and does not hear an update that takes it out or a delete at all. Give such a table `REPLICA IDENTITY FULL` to hear them. <gap>Under the default replica identity, a token with conditions outside the key cannot hear an update that takes a row out or a delete because looking up the old row is not implemented.</gap>

### Resuming

The cursor is the consumer's to keep, and nothing is acknowledged: a join with the last cursor gets every matching transaction after it, also after the backend itself restarted. A topic ends in one of these ways:

| The backend gets | It means | Then |
| --- | --- | --- |
| `phx_close` `{"reason": "expired"}` | The token's expiry passed, an hour after it was read at most. | Read a fresh token and join with it and the last cursor. |
| `phx_close` `{"reason": "gap"}` | The changes service no longer holds every transaction after the cursor, or the query fell that far behind. | Copy the resource again from a new read, and join with its token and no cursor. |
| `phx_close` `{"reason": "revoked"}` | The token's session ended, such as by a sign-out or a ban. | Sign in again. |
| `phx_close` `{"reason": "refused"}` | The service refused the registration, such as for a cursor that does not open. | As for `gap`. |
| `phx_error` | The relay lost the changes service. | Nothing: the relay registers the query again after its last cursor once the service is back. |
| The socket closes | | Connect again with a new ticket, and join with a fresh token and the last cursor. |

The service holds the latest transactions in memory, as many as its `tail_transactions` setting, and a cursor resumes only within them: a backend that stays away longer, or a service that restarted or had its replication slot created again, ends in `gap`. <gap>A cursor older than the changes service's in-memory tail cannot resume because replay from its archive is not implemented.</gap>

### Copying one resource

A backend that keeps a copy of `orders` in another database reads a token first, so its snapshot comes before the copy, then copies every page, and follows the feed from the token's snapshot. A change the copy already holds is applied again, which reads the record as it stands, so the copy ends up current either way:

```ts
const app = 'https://shop.example.com'
// `session` holds the sync user's sign-in cookie; `target` writes the other database and keeps the cursor.
const apiToken = async () => (await (await fetch(`${app}/api/auth/token`, { headers: { cookie: session } })).json()).token as string
const get = async (path: string, headers: Record<string, string> = {}) =>
  fetch(`${app}/api/v1/${path}`, { headers: { authorization: `Bearer ${await apiToken()}`, ...headers } })

const liveToken = async () => (await get('orders?page_size=1', { prefer: 'live' })).headers.get('protobase-live')!

const copyAll = async () => {
  let page = ''
  do {
    const { items, next_page_token } = await (await get(`orders?page_size=500${page && `&page_token=${page}`}`)).json()
    await target.upsert(items)
    page = next_page_token
  } while (page)
}

const apply = async (changes: { operation: string; key: Record<string, string> }[]) => {
  for (const { operation, key } of changes) {
    if (operation === 'truncate') return copyAll()
    const id = key.id!
    const answer = await get(`orders/${encodeURIComponent(id)}`)
    // Deleted, or no longer readable by the sync user
    if (answer.status === 404) await target.remove(id)
    else await target.upsert([await answer.json()])
  }
}

const follow = async () => {
  const { ticket, url } = await (await fetch(`${app}/api/relay/ticket`, { method: 'POST', headers: { authorization: `Bearer ${await apiToken()}`, 'content-type': 'application/json' }, body: '{}' })).json()
  const socket = new WebSocket(`${url}/websocket?vsn=2.0.0&ticket=${encodeURIComponent(ticket)}`)
  let ref = 0
  let stopped = false
  const send = (joinRef: string | null, topic: string, event: string, payload: object) => socket.send(JSON.stringify([joinRef, String(++ref), topic, event, payload]))
  const join = async () => {
    const token = await liveToken()
    // No cursor yet: copy from the token's snapshot first
    const cursor = await target.cursor()
    if (!cursor) await copyAll()
    send('1', 'live:orders', 'phx_join', { live: token, ...(cursor && { cursor }) })
  }
  const heartbeat = setInterval(() => send(null, 'phoenix', 'heartbeat', {}), 30_000)
  socket.onopen = () => void join()
  socket.onclose = () => {
    clearInterval(heartbeat)
    if (!stopped) setTimeout(follow, 5_000)
  }
  socket.onmessage = async ({ data }) => {
    const [, , topic, event, payload] = JSON.parse(data)
    if (topic !== 'live:orders') return
    if (event === 'change') {
      await apply(payload.changes)
      return target.saveCursor(payload.cursor)
    }
    if (event !== 'phx_close') return
    // The sync user's session ended: it signs in again before following again
    if (payload.reason === 'revoked') {
      stopped = true
      return socket.close()
    }
    if (payload.reason !== 'expired') await target.saveCursor(undefined)
    void join()
  }
}

void follow()
```

`onmessage` does not wait for the frame before it, so a real backend queues them and applies one at a time. A frame is handed to the backend as many times as a join after an older cursor sends it again, so applying it must be safe to repeat, as reading the record again is. Follow a resource with a [tenant](/reference/data-config/#resource), a soft delete or a filter on a table with `REPLICA IDENTITY FULL`, or its deletes do not come (see [Changes](#changes)).

## Not reachable yet

The changes service serves more than live queries, which an app cannot use yet:

- <gap>A backend cannot pull an app's changes from the changes service (`GET /apps/<app>/changes`, over a WebSocket, server-sent events or long polling) because issuing a token for it, with a `payload` such as `raw` and the service's issuer, is not implemented.</gap>
- <gap>The app cannot hand its changes to webhooks or functions through the changes service because putting its destinations there is not implemented.</gap> The app's own [webhooks](/reference/webhooks/) and [events](/reference/events/) go through its outbox instead.
- <gap>The app cannot read the changes service's archive, such as for record history, because reading it is not implemented.</gap> Whoever runs the service may still keep one, as its [Archive](https://github.com/PrototeamHQ/protobase-changes#archive) section says, and the bundle's [change model](/reference/cli/#the-manifest) names which table holds which resource.

---
title: Status
description: People set their own status, busy, do not disturb or a text such as "Having lunch", which the people they share an organization with see beside their name, and do not disturb holds their push notifications.
---

## Turning it on

<gap>A status cannot differ per organization, and there are no do-not-disturb schedules, because neither is implemented.</gap>

A status says whether someone wants to be reached: an availability, busy or do not disturb, and a short text of their own, such as "Having lunch" or "On vacation 🌴". You turn it on in `protobase.config.ts`:

```ts
import { defineConfig } from '@protobase/config'

export default defineConfig({
  auth: { organizations: { enabled: true, default: { id: 'main', name: 'Main', slug: 'main' } } },
  status: {},
})
```

Then run `protobase migration`, which records the statuses table, `status.statuses`, in the project's snapshot, and `protobase migrate`, which makes it. `status: { schema: 'presence' }` puts the table in another schema. Its user column points at the auth store's users table, or the one [`users.keyTable`](/reference/auth/#a-view-over-another-systems-users) names, and is `uuid` when auth's users have uuid ids, else `text`. `protobase dev` and `protobase serve` refuse to start while the [record of migrations](/guides/deploy/#the-record-of-migrations) lacks the table. Once it is written, changing `schema` is refused, since Protobase does not write renames. Without `status` there is none of it: no menu item, no endpoints, no table and no migration, and notifications go out as before.

People see the statuses of those they share an [organization](/reference/auth/#organizations) with, so status needs organizations: an app without them stops at startup, and `protobase migration` says why.

## Setting a status

Someone signed in as themselves opens "Set a status" in the [user menu](/reference/user-menu/) and picks:

- an availability: automatic, the default, which says nothing; busy; or do not disturb;
- a text of at most 100 characters, one line of plain text; an emoji typed in it is one character;
- when it clears: never, in 30 minutes, 1 hour or 4 hours, at the end of today or of this week (midnight, Sunday night for the week, in their own time zone), or at a date and time they choose.

Their status then shows by their name at the bottom of the sidebar, and the item shows it; they change it or clear it there at any time. Staff [signed in as the person](/reference/auth/#staff-sign-in) see no item.

Each person has one status, shown in every organization they are in. Only they set it: the server takes the person from the session, never from the request, and refuses staff signed in as them, visitors and outside apps acting for them, such as an MCP client. A text with control characters, a line break among them, or over 100 characters is refused with a `400` that says why, and so is a clear time that has passed. The text is always shown as text, never as HTML.

| Request | |
| --- | --- |
| `GET /api/status` | the caller's own status, `{ status }`, `null` without one |
| `PUT /api/status` | sets it from `{ availability, text, clearsAt }`, each required, `text` and `clearsAt` `null` for none and never; answers `{ status }` |
| `DELETE /api/status` | clears it; answers `204` |
| `GET /api/status/people` | `{ statuses }`, the statuses of everyone who shares an organization with the caller, their own among them |

A status is `{ userId, availability, text, clearsAt }`, with `availability` one of `automatic`, `busy` and `do_not_disturb`, and `clearsAt` an ISO time or `null`.

## Who sees it

The members of every organization the person is in see their status. Someone who shares no organization with them gets nothing, as for a person they cannot see: `GET /api/status/people` leaves them out. A visitor, signed in as no one, is refused with a `401`. <gap>`GET /api/status/people` cannot page because paging statuses is not implemented, so it answers every status set by those who share an organization with the caller, which suits a team, not thousands of people.</gap>

## How it clears

A status ends at its clear time for everyone, also while the person has no page open: the server reads a status whose time has passed as none, and do not disturb ends with it.

A page reads the statuses again every 15 seconds while it is in view, and when it comes back into view, over the connections it already has, so another person's change, or a status whose time has passed, shows within 15 seconds without reloading. It opens no connection of its own: a page near the 6 connections a browser keeps per server under HTTP/1.1 keeps working.

## Do not disturb

While someone is on do not disturb, when a [send](/reference/notifications/#sending)'s job runs, the send pushes to none of their devices, through any sender, built-in or the app's own. A send for the inbox still keeps the notification in their history, so the bell shows it and counts it unread. Nothing of that send is pushed later, when do not disturb ends. The others in the same send are pushed as usual. A send to devices, `{ deviceIds }`, holds the devices of someone on do not disturb too. Busy is a mark only, and holds nothing.

Your own server code asks the same question with `onDoNotDisturb(db, statusNames(options), userIds)` from `@protobase/server`, which answers the set of those on do not disturb now, so whatever else alerts people holds it alike.

## In the app

The members page and the sidebar show who is online, away or offline beside each person's status, from the [realtime relay's presence](/reference/realtime-relay/#presence), with no code of yours. The organization's members page shows each member as online, away or offline beside their status, and a sidebar record whose mark names a person, such as a direct message, shows that person's presence and status beside its title, with the status text on hover and in the row's name (see [Marks per reader](/reference/sidebar/#marks-per-reader)). Someone the relay leaves out shows no presence, and without the relay nothing shows but the statuses. <gap>A sidebar row cannot show the presence of several people, such as a group conversation's, because a mark naming more than one person is not implemented.</gap>

A status whose clear time has passed shows nothing, even before the page reads the statuses again.

## The client

`client.status` of `@protobase/client` reads and sets the signed-in person's own status and reads the others':

```ts
const lunch = await client.status.set({ availability: 'busy', text: 'Having lunch', clearsAt: new Date(Date.now() + 3_600_000).toISOString() })
const everyone = await client.status.people()
const { statuses } = await client.status.peoplePage({ ids: ['user-id'] })
await client.status.clear()
```

Use `peoplePage({ ids })` for up to 100 people you already know, as the app does for member names and lists. To browse statuses, call `peoplePage()` and pass the returned `next` as `after` until there is no next page. Each page contains at most 50 statuses. Both calls apply the same visibility rules as `people()`.

`set` rejects with an `ApiError` whose `slug` is `invalid-status-text`, `invalid-clear-time` or `invalid-status` for what the server refuses, and `own-sign-in-only` for staff signed in as the person.

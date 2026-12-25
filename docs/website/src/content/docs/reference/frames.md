---
title: Frame elements
description: Heavy interactive visuals of your own, built into a sandboxed page that gets its data only from the app.
---

A frame element draws a visual that no block draws, such as a canvas, a graph editor or a remote console, with code of your own. The code runs in a sandboxed frame with an opaque origin: it cannot read the app's cookies, storage, token or page, calls no API, and connects to nothing. It gets its props, the records it declares and the app's theme from the app, and asks the app to run actions, follow links and give tickets over the frame protocol, which `@protobase/frame` speaks for it. Frames are for heavy visuals; anything a tree of [blocks](/reference/blocks/) can draw is a tree.

## Declaring one

`frame(name, options)` from `@protobase/layout` declares the element, which a tree places like any block. This is the ERP example's order spread, on its overview page:

```tsx
/** @jsxImportSource @protobase/layout */
import { Chart, frame } from '@protobase/layout'

export const OrderSpread = frame<{ label: string }>('OrderSpread', {
  bundle: './order-spread/main.ts',
  reads: { orders: { resource: 'orders', filter: "status != 'cancelled'", sort: ['created_at desc'], fields: ['id', 'total', 'status', 'created_at'], limit: 200 } },
  height: { min: 300, max: 300 },
  fallback: [<Chart resource="orders" groupBy="status" type="bar" />],
})
```

| Option | What it does |
|---|---|
| `bundle` | The frame's entry module, relative to the file that declares it, written as a string. `protobase build` bundles it with what it imports into one page. |
| `needs` | What it sits in: `page` (the default), `record` (the record around it), `list`, `form` or `file`, the last three in [their own slots](#a-list-display). |
| `reads` | Records the app reads for it, by name: `resource`, and `filter`, `sort`, `fields` and `limit` as a list's, or `all: true` instead of `limit` for every record the read finds; `optional: true` for one a caller who cannot read it gets empty, keeping the frame. They are planned with the page's other reads, one read each, and a filter may take `{{path}}`s of the record around it and [`related()`](/reference/api/#filtering-through-related-records) terms as a list's filter does. |
| `actions` | Named actions of the view it may ask the app to run. |
| `tickets` | API functions it may ask the app to call for a ticket of the app's own making, which its socket checks itself. |
| `sockets` | API functions whose socket (`/api/functions/<name>`) it may connect to, with a [socket ticket](#socket-tickets) or one of `tickets`. |
| `changes` | `.live()` resources whose changes it hears as they happen: which record changed and how, never its values. |
| `sandbox` | `allow-pointer-lock` or `allow-downloads`, besides scripts. |
| `fullscreen` | `true` lets it show itself on the whole screen with `requestFullscreen()`, such as a console's Full screen button; its iframe allows nothing of the kind otherwise. |
| `height` | `min` pixels (240 by default) and `max` pixels or a share of the window, such as `'80vh'`. The app sizes the frame to its page within them, so the app's page scrolls. |
| `phone` | `frame` or `fallback`: what a phone draws. `fallback` by default for a frame that edits a field. |
| `fallback` | Elements drawn where the frame does not run: on phones when `phone` says so, while it sleeps, when it fails to start in 10 seconds, and in the page's [text form](/reference/layouts/#text-form). |

The server checks a frame where it starts: a read the API would refuse, such as one of a resource, a field or a `related()` term's resource the app does not have, an action no resource it can act on has, a ticket or socket function the app does not have, or a `changes` resource that is not live, stops it, naming the frame and the read. A caller who cannot read one of its reads, a field they name or what their filter or sort reads sees its fallback's place left out, as any block. A read declared `optional: true` is the exception: such a caller gets the frame with that read empty, `[]`, and the others as they are, such as a map whose role sees only some of what it draws, so the frame decides what to draw without it; the read is neither planned for them nor named in their `/api/meta`. `protobase doctor` lists every frame and what it may ask for.

### Every page of a read

Without `limit`, a read holds the API's largest page, 500 records. A frame that must draw everything, such as a map of all open work, declares `all: true`: the app reads the read's pages one after another, 500 records each, and passes the frame every record once the last is in, again whenever the read changes.

```ts
reads: { tasks: { resource: 'tasks', filter: 'state != "done"', fields: ['id', 'title', 'objective_id'], all: true } }
```

A read of every page takes no `limit`, and its filter cannot tie it with a `{{path}}` to the records of a read around it, such as a `RecordCard`'s, which one read gives a page of rows per record.

## The frame's code

The bundle imports `@protobase/frame` and connects:

```ts
import { connect } from '@protobase/frame'

const frame = await connect()
draw(frame.reads.orders, frame.props)
frame.on('reads', (reads) => draw(reads.orders, frame.props))
canvas.onclick = () => frame.navigate({ to: { kind: 'record', resource: 'orders', key } })
```

| Member | What it is |
|---|---|
| `props`, `locale` | Its element's props, and the reader's language. |
| `context` | What it sits in: `resource` and `record` (`{ key, record }`), a list display's `list` (`{ rows, total }`), or a viewer's `file` (`{ name, type, content, siblings }`, its content a Blob). |
| `reads` | The rows of each declared read, by name. |
| `theme`, `size` | Light or dark with the app's default colour, font and radius tokens, which `connect` applies to the page's root; its width and whether it is a phone's. |
| `on(event, listener)` | Hears `context`, `reads`, `theme`, `size`, `form`, `changes` and `error` as they change; the rows of a read follow its live updates. |
| `runAction(name, { read, key })` | Runs a declared action, as its button would, asking first when it has a confirm, inputs or a dialog: on the record around it, or on the row `key` of the read `read` or of the list. Resolves `{ ok, problem }`. |
| `navigate(destination, { newTab })` | Goes to an address of the app (`{ to }`), which the app checks, or to a web or mail link (`{ href }`). |
| `links(destinations)` | The real addresses of places to link to, in order, for `<a href>`s: see [links and activity](#links-and-activity). |
| `focus(take)` | Takes the keyboard, or gives it back. |
| `socket(fn, { params })` | Opens one of its `sockets` with the app's [socket ticket](#socket-tickets), which seals `params` as the socket's query. Resolves the WebSocket. |
| `ticket(fn, body)`, `socket(fn, ticket)` | Asks for a ticket, the app's socket ticket for one of its `sockets` or one from a declared ticket function, and opens a declared function's socket with it as the URL's `ticket`. |
| `readFile(name)` | In a [file's viewer](#a-field-or-a-file): the content of one of its siblings, by name, as a Blob. |
| `form`, `setValue`, `setValidity` | In a [field's editor](#a-field-or-a-file): the value, whether it is read-only, refused or changed, and setting it and saying whether it can be saved. |

It reports its page's height to the app by itself, a popover appended to the body included. A menu placed against the page from inside another element, with `position: absolute` and no positioned element around it, counts only in a page whose style says `body { position: relative }`. The protocol is version 1: the app answers the frame's first `ready` with `init` and a MessagePort, and both talk only over that port; each side drops a message whose version or kind it does not know.


## The app's components

A frame draws buttons, dialogs and fields with the app's own components, never lookalikes of its own: `@protobase/ui/frame` holds `Button`, `Dialog`, `Spinner`, `Field`, `Input`, `Textarea`, `Select`, `Switch`, `Checkbox`, `Segmented`, `Choices`, `Badge` and `Skeleton`, without the rest of the app, and `@protobase/ui/frame.css` styles them as the app does. `protobase build` compiles the frame's stylesheets with Tailwind, so its own files may use the app's utility classes, such as `bg-primary` or `text-muted-foreground`, too.

The app's theme supplies the page's default tokens and updates them when the app switches between light and dark. An unlayered rule in the page can override a token. For example, `:root { --border: currentColor; }` gives the frame its own border colour while tokens such as `--background` continue to follow the app.

`showTextsIn` loads the texts of these parts alone, in the reader's language, before they draw:

```tsx
import '@protobase/ui/frame.css'
import { createRoot } from 'react-dom/client'
import { connect } from '@protobase/frame'
import { Button, showTextsIn } from '@protobase/ui/frame'

const frame = await connect()
await showTextsIn(frame.locale === 'nl' ? 'nl' : 'en')
createRoot(document.body.appendChild(document.createElement('div'))).render(<Button variant="primary">Full screen</Button>)
```

## Links and activity

A frame links to a place as any page does, with an `<a href>`: `links` asks the app for the address of each place, an address of the app (`{ to }`) or a web or mail link (`{ href }`), and gives `undefined` for one the app cannot follow. A click on a link with one of those addresses goes there through the app, in place, or in a new tab for a middle or modified click; the browser shows the address as the link's preview, and copies it and opens it in a new tab from its menu.

```ts
const [task] = await frame.links([{ to: { kind: 'record', resource: 'tasks', key } }])
const open = document.createElement('a')
open.textContent = 'Open the task'
if (task) open.href = task
panel.append(open)
```

A frame that shows activity names the live resources it follows in `changes`, and hears each change of their records as the page does, without its values: `frame.on('changes', (changes) => pulse(changes))`, each change a `{ resource, key, operation }`. It hears only the resources the person can read, and nothing while it sleeps. Its reads follow their live updates without it.

## Isolation

The app reads the frame's page from its own origin, checks it against the SHA-256 the build named, and draws it as the document of an iframe with `sandbox="allow-scripts"` and never `allow-same-origin`, so it has an opaque origin. Before the page's own head it puts a Content-Security-Policy that runs only the page's inline scripts, by their hashes; takes styles, images, media and fonts only from the page and `data:` or `blob:` URLs; and connects to nothing but the sockets of its declared functions. The frame gets only what the caller's `/meta` and reads give them; no token, cookie or ETag reaches it.

`protobase build` writes each page to `public/frames/<name>.<hash>.html`, which the signed `release.json` of a mobile app lists with every other file. `protobase serve` answers them as immutable and as a page that runs nothing when opened by itself (`Content-Security-Policy: sandbox; default-src 'none'`). A host that serves `public/` itself should send the same headers for `frames/`. `protobase dev` builds a frame's page each time the app asks for it, so reloading the app draws the latest code.

## Socket tickets

A frame holds no credential of the person's, so its socket cannot sign in with their cookie. `frame.socket('console')` asks the app for a ticket of one of its `sockets` instead and opens the socket with it; the function sees the signed-in person and their roles, as for a socket the app's own page opens. The app makes the ticket at `POST /api/socket-tickets/<function>`, for a caller that function lets call it: it holds the page's own session credential, sealed with the app's secret, so the frame can neither read it nor use it for anything but opening that function's socket within a minute.

A socket about one record takes it as a parameter, `frame.socket('vm-console', { params: { vm_id } })`. The ticket seals the params, and the socket's request has them as its whole query, so the frame cannot add or change one after the app made it. The app checks them against the function's `query` schema when it makes the ticket, and refuses with `400` `invalid-params` those the schema refuses, and any for a function without one; the function gets them as `context.query`, and still checks the caller may use that record:

```ts
// query.vm_id is the VM the ticket was made for
export default defineFunction({ roles: ['admin'], query: z.object({ vm_id: z.uuid() }) }, (_request, { query, acceptWebSocket }) =>
  acceptWebSocket(vmConsole(query.vm_id)),
)
```

The socket stays bound to that session. The framework's check of an open socket each minute signs in with it again, so the socket closes with `1008` within a minute once the session ends, as signing out ends it, or the person is banned, or their roles or organization change; the function's own `recheck` runs after it. A ticket opens its function's socket once, whichever of the app's processes it reaches, by a `GET` of the function's own path: used again, on another path or method below it, of another function, older than a minute or not sealed by the app, it opens nothing (`401`). A frame's own ticket function, under `tickets`, still works for a socket that checks its tickets itself.

## Sleep and limits

A frame runs while it is near the screen, and a page runs at most four at once, in the order they came into view; one past them, or out of view, sleeps and shows its fallback until it runs again with a fresh start.

## A list display

`d.frame(element, { name, label, fields })` draws a list with a frame declared with `needs: 'list'`: it gets the rows the list page loads, of `fields`, with the list's filter, search and order, and runs the view's actions on one by its key. <gap>A list display's frame cannot load the list's next page because paging a frame's list is not implemented.</gap>

## A record page

`.record({ frame: <Console /> })` on a view makes the record page at `/<resource>/<key>` a frame declared with `needs: 'record'` (or `'page'`), such as a virtual machine's remote console. The frame fills the content area beside the sidebar, as tall as the area, which does not scroll while it shows; the top bar's breadcrumb names the record, since the page has no heading. It gets the record as its `context`, plans its reads with the page and runs the view's actions on the record. The record's standard page stays at its address with `standard: true`, where the frame can link with `links`:

```tsx
export const Console = frame('Console', { bundle: './console/main.ts', needs: 'record', sockets: ['console'], sandbox: ['allow-pointer-lock'], fullscreen: true, fallback: [<Link to={{ kind: 'record', resource: 'vms', key: '{{id}}', standard: true }}>VM details</Link>] })

view<typeof vms>('vms').record({ frame: <Console /> })
```

```ts
const [details] = await frame.links([{ to: { kind: 'record', resource: 'vms', key: frame.context.record.key, standard: true } }])
```

Its fallback draws in the area where the frame does not run. A caller who may read neither the frame's reads nor its fallback gets the standard page.

## A field or a file

`r.body.frame(<OutlineEditor />)` edits a field on forms with a frame declared with `needs: 'form'`: the frame gets the value and sets it, and the form keeps the draft, Save and Discard; a value the form changes itself reaches the frame as a reset. Elsewhere the field shows as it would without it. `r.report.frame(<ReportViewer />)` on a file field opens its file in a frame declared with `needs: 'file'`, which gets the file's content; `r.file.frame(<PullRequestViewer />, { types: ['application/vnd.example.pull-request+json'] })` opens only files of those media types in it, and the others in the viewer for their type. A file's frame gets its [siblings](/reference/files/#sibling-files) as a viewer does, nearest first, each `{ name, type, size, key, field }`: it links to one with `links([{ to: { kind: 'record', resource, key, file: field } }])` and reads one with `readFile(name)`, which reads only those. A frame in these slots declares no reads. <gap>Save cannot wait for a frame editor's validity because a form check a field editor reports is not implemented; the frame's message shows under it.</gap>

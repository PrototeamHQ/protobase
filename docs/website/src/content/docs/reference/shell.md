---
title: App shell
description: Trees in the top bar and a banner, the app's own actions in the top bar and the dialogs they open, function reads conditions decide on, the sign-in page filled in or redeeming a one-time link code, and session facts that conditions read.
---

The shell is what stands around every page: the top bar, a banner below it and the sign-in page. An app adds to it with one `shell(...)` export from `config/index.ts`, and each [server plugin](/reference/server-plugins/) may add one more. All of it is data the server checks as it starts and prunes for each caller in `/api/meta`, so nothing of it runs in the browser but Protobase's own blocks.

```tsx
// config/shell.tsx, re-exported from config/index.ts
/** @jsxImportSource @protobase/layout */
import { Link, Show, Text, shell } from '@protobase/layout'

export const appShell = shell({
  topBar: <Show when='@user.roles:"staff"'><Text>Staff</Text></Show>,
  banner: <Show when="@session.guest = true"><Text>This app was built without an account. </Text><Link href="https://example.com/guests">What is a guest app?</Link></Show>,
  actions: (a) => [
    a.flow('keep_app', { label: 'Sign in to keep this app', when: '@session.guest = true', steps: [{ call: 'keep-app', name: 'claim' }, { go: '{{@data.claim.url}}' }] }),
    a.link('use_template', { label: 'Use this template', href: 'https://example.com/templates/crm' }),
  ],
  signIn: {
    prefill: { email: 'demo@example.com', password: 'demo-password' },
    redeem: { param: 'access', function: 'redeem-access' },
    notice: { text: 'This is a demo: sign in with the account filled in.', links: [{ label: 'Use this template', href: 'https://example.com/templates/crm' }] },
  },
})
```

| `shell(...)` | |
| --- | --- |
| `topBar` | A tree drawn at the end of the top bar, before its built-in buttons such as the bell. |
| `topBarEnd` | A tree drawn after everything else in the top bar, before the built-in buttons: an item that stays last, such as Connect AI. It is checked and served as `topBar` is. |
| `banner` | A tree drawn across the page below the top bar. |
| `actions` | The app's own [actions](#actions) in the top bar. |
| `data` | [Function reads](#function-reads) the trees and actions read as `@data.<name>`. |
| `signIn` | The [sign-in page's options](#the-sign-in-page). |

The trees are the blocks a [composed page](/reference/layouts/) draws outside a record: text, links, counts, lists and [conditions](/reference/layouts/#conditions), and [named trees](/reference/layouts/#named-trees). They draw around every page, so they set no address of their own: a `Page`, `Tabs`, a `SelectInput` or a block's `select` in one stops the config from loading. What a tree names that the app does not have stops startup, as on a page. A `Show` that reads only what the session says of the reader, `@user.*` and `@session.*`, is decided on the server: a reader it fails for never gets what it holds.

A tree that draws nothing takes no room: a tree whose top box is left empty, such as a `Row` whose every `Show` is off, is hidden, so the top bar keeps no gap for it, and the banner strip shows only while one of its trees draws something. Its top box is a `Row`, `Column` or `Box`; another empty element at the top, such as an image, still shows.

The app's shell comes first, then each plugin's, in the order they run. An action name, a field to fill in or an address parameter to redeem that two of them hold stops startup, naming both. With `createAdmin` directly, pass the export as `shell`; `configExports` gives it, and refuses a config that exports two.

## Actions

The shell's actions are buttons in the top bar for the app itself, on no record: `a.link(name, { label, href | to })`, a real link that opens an `https:` page in a new tab, and `a.flow(name, { label, steps })`, a [flow](/reference/dialogs/#flows) of [dialogs](/reference/dialogs/#dialogs) and API function calls that may end with a [go step](/reference/dialogs/#going-where-a-call-says). A flow's dialogs open on no record: their slots read their own inputs and [function reads](/reference/dialogs/#function-reads), and those of the dialogs before them, and what the calls before them answered, `{{@data.<name>.<key>}}`, never a record's field, which stops startup. A last dialog whose button would run nothing, such as steps to follow, has Close alone.

```tsx
export const plans = dialog('plans', <Dialog title="Choose a plan"><Select name="plan" label="Plan" choices={{ function: 'app-plans' }} required /></Dialog>)

export const appShell = shell({
  data: { billing: { function: 'app-billing' } },
  banner: <Banner tone="success" title="Thanks for upgrading" param="upgrade" value="done">Your app is on the {'{{@data.billing.plan_name}}'} plan.</Banner>,
  actions: (a) => [
    a.flow('upgrade', { label: 'Upgrade', when: '@data.billing.payer = true', steps: [{ dialog: 'plans' }, { call: 'app-checkout', name: 'checkout', body: { plan: '{{@form.plan}}' } }, { go: '{{@data.checkout.url}}' }] }),
  ],
})
```

An action's `when` reads the reader, `@user.roles`, `@user.id`, `@user.organization_id` and [session facts](#session-facts), and the shell's [function reads](#function-reads), `@data.<name>.<key>`. One that reads only the reader is decided by the server for each caller, so `/api/meta` gives a caller only the actions whose `when` holds for them, without the condition. One that reads a function read is decided in the browser once the read has answered, so the button shows only then; it is no access rule, as the API decides what its functions allow. `/api/meta` leaves out a flow whose functions the caller may not call or whose dialogs they do not get. A `when` that names a record's field, a count, the time or a read the shell does not have stops startup.

### A menu of the shell's actions

A tree of the shell places the shell's own actions by name, as a page's tree places its own: `<Action name>` with no `resource`, such as in a [`Menu`](/reference/blocks/#menu) of the top bar. An action a tree places is no button of the bar's own any more; it shows where the tree has it, its flow's dialogs over the page, and is left out for a caller who does not get it. Its `logo`, and a `Link`'s, is a small picture before its label, and a `Link`'s `href` reads the shell's reads, such as a link to the workspace in a chat app:

```tsx
export const appShell = shell({
  data: { workspace: { function: 'workspace' } },
  topBar: (
    <Menu label="Connect AI">
      <Link href="https://chat.example/new?workspace={{@data.workspace.slug}}" logo="/logos/chat.svg">Chat</Link>
      <Action name="connect_editor" logo="/logos/editor.svg" />
    </Menu>
  ),
  actions: (a) => [a.flow('connect_editor', { label: 'Editor', steps: [{ dialog: 'editor_steps' }] })],
})
```

A tree that names an action the shell does not have stops startup. A link in the steps that opens another app, such as an editor's `editor://` install link, needs its scheme in [`linkSchemes`](/reference/config/admin-app/#linkschemes).

## Function reads

`data` names reads of [API functions](/guides/api-functions/): `{ <name>: { function, query? } }`, each `GET /api/functions/<function>` with `query`, made as the reader once for each page of the app that opens. The shell's trees read the answer as `@data.<name>.<key>`, in a `Show` or a `{{…}}` slot, and its actions' `when` does too, such as "this person pays for the workspace", which the platform's function answers from its own records for whoever asks. As it is an answer of the moment and no fact of the session, the browser decides what reads it, never `/api/meta`.

- A read's name is lowercase words joined by `_`, and its `query` holds fixed values and `{{@params.<name>}}`, the page address's query parameter of that name, as no record is around the shell: a value that is that slot alone leaves the parameter out while the address has none, and one inside longer text is filled with nothing. A [`FunctionData`](/reference/dialogs/#function-reads) on a page that reads the same function with the same query shares the shell's answer and draws at once from it; startup stops on another slot, on a function the app does not have, and on a name two shells hold.
- `/api/meta` names a caller only the reads whose function they may call, and prunes what reads the others.
- A read that fails holds nothing, so a condition on it holds for nobody, as one on a missing field.

### Reading again until it holds

`poll: { when, until, every, times }` reads it again while the platform finishes something the person started elsewhere, such as a payment they just came back from. When the page opens at an address `when` holds of, a condition on `@params.<name>` such as `@params.upgrade = 'done'`, the read reads again every `every` seconds while the tab is in view, until `until` holds of its answer, a condition on `@data.<name>.<key>` such as `@data.billing.subscribed = true`, or it has read `times` times, at most 100. Until then it holds nothing, so what reads it waits: an Upgrade button whose `when` reads it does not show before the payment is confirmed. Then it holds its last answer. It reads the query of the address it started at to the end, even once that address changes, such as when an [address notice](/reference/blocks/#address-notices) takes the parameter out of it; it starts again only at another address `when` holds of.

```tsx
export const appShell = shell({
  data: {
    billing: {
      function: 'app-billing',
      query: { upgrade: '{{@params.upgrade}}' },
      poll: { when: "@params.upgrade = 'done'", until: '@data.billing.subscribed = true', every: 2, times: 15 },
    },
  },
  banner: <Banner title="Confirming your payment" param="upgrade" value="done"><Text>This takes a few seconds.</Text></Banner>,
  actions: (a) => [a.link('upgrade', { label: 'Upgrade', when: '@data.billing.subscribed = false', href: 'https://pay.example/checkout' })],
})
```

Startup stops on a `when` that reads anything but the address, an `until` that reads anything but the address and the read's own answer, an `every` that is no whole number of seconds from 1 to 3600, and a `times` that is none from 1 to 100.

## The sign-in page

`signIn` takes what the sign-in page offers before anyone signs in. It is the same for everyone, served in the sign-in status (`GET /api/auth/status`, as `signIn`).

| `signIn` | |
| --- | --- |
| `prefill` | The form's `email` and `password`, filled in as the page opens, such as a demo app's shared account. What someone types replaces them. |
| `redeem` | `{ param, function }`, or a list of them: a one-time code in the page's address, such as `?access=<code>`. |
| `notice` | `{ text, links?, when?, place?, everywhere? }`: a notice above the form, with buttons under it, its `text` one line per `\n` with parts in bold between `**`, such as `You are a guest of **Acme**.\nYour access ends **tomorrow**.`; with `place: 'bar'`, it sits in a bar across the top of the page, its buttons beside its text; with `everywhere: true`, it shows on every page someone signed out sees, such as Forgot password, the sign-up steps, the emailed code and a reset or invitation link, not on the sign-in step alone. Its buttons: an `https:` link `{ label, href }`, which opens in a new tab, or `{ label, action }`, one of the shell's own [actions](#actions), such as a flow whose dialog shows the steps to use a template; with `when`, only once the page's `data` answered so. |
| `data` | Reads of public [API functions](/guides/api-functions/) the page makes before anyone signs in, `{ <name>: { function, query? } }`, which a notice's `when` reads as `@data.<name>.<key>`. |

A notice's `{ label, action }` runs that action of the shell on the sign-in page for someone not signed in, its dialogs over the page as in the top bar. The sign-in status serves it and the dialogs it opens, so every function its calls and dialogs call or read must be `public: true`, and they read no resource; startup stops on an action the shell does not have, or one that calls or reads another function.

A notice with `when` shows only while the page's reads say so, such as a demo's line while the platform's function says the demo is open: `notice: { text: 'This is a demo.', when: '@data.demo.open = true' }` with `data: { demo: { function: 'demo-status' } }`. The page reads each once as it opens, without a session, so each function must be `public: true`, and its `query` holds fixed values; a read that fails holds nothing, so its notice stays out. Startup stops on a function that is missing or not public, and on a `when` that reads anything but those reads.

With a code to redeem in the address, someone signed out does not see the sign-in page: the page takes the code out of the address and posts `{ code, path }` to the [API function](/guides/api-functions/) `function`, `path` being the page it was opened on without the code. The function answers `{ url }`, an `https:` URL or a path of the app, and the page goes there, such as to the identity provider's sign-in that trades the code. Only the page spends the code, never a link preview, and it does so once. A function that refuses the code, or does not answer, says so above the sign-in page. Someone signed in has nothing to trade: the code only leaves the address and is forgotten, so signing out later trades nothing. While the page still checks a session it kept from the last visit, the code waits for that check, and is traded only if the server finds that session ended: signing out meanwhile, or a check that fails, drops it, and the person can open the link again. The function must be `public: true`, as nobody signed out could call it otherwise, and startup stops on one that is missing or not public.

## Session facts

A session fact is a value the server works out from each caller's session, which conditions read as `@session.<name>`: in a `Show`, a `Match`, a view's or a section's `when`, and a shell action's `when`. It reads the session as the authenticator gave it, the person's key, roles, organization and, from a token that names one, their `email`, and nothing else, so it costs no query. `/api/meta` gives each caller theirs in `reader.facts`.

```ts
export default defineServerPlugin({
  name: 'guests',
  contribute: () => ({
    sessionFacts: { guest: (session) => (session.anonymous ? undefined : (session.user.email?.endsWith('@guest.example.com') ?? false)) },
  }),
})
```

A fact answers text, a number or a boolean, or `undefined` when it has none for the session; a comparison with a fact a session has no value for holds for nobody, as one with a missing field. Its name is lowercase words joined by `_`. Server plugins declare facts as `sessionFacts`, and `createAdmin` takes the app's own as `sessionFacts`. A condition that names a fact nobody declares stops startup, and so does a fact two of them declare. In a [typed layout](/reference/layouts/#typed-layouts), `session('guest').eq(true)` writes `@session.guest = true`.

<gap>A shell cannot add to the side panel or replace the logo, because shell regions for them are not implemented.</gap> <gap>A shell's function read cannot pass the reader to its function as a query, because reader slots in a shell read's query are not implemented; the function knows the reader from the request.</gap>

---
title: App shell
description: Trees in the top bar and a banner, the app's own actions in the top bar, the sign-in page filled in or redeeming a one-time link code, and session facts that conditions read.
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
| `banner` | A tree drawn across the page below the top bar. |
| `actions` | The app's own [actions](#actions) in the top bar. |
| `signIn` | The [sign-in page's options](#the-sign-in-page). |

The trees are the blocks a [composed page](/reference/layouts/) draws outside a record: text, links, counts, lists and [conditions](/reference/layouts/#conditions), and [named trees](/reference/layouts/#named-trees). They draw around every page, so they set no address of their own: a `Page`, `Tabs`, a `SelectInput` or a block's `select` in one stops the config from loading. What a tree names that the app does not have stops startup, as on a page. A `Show` that reads only what the session says of the reader, `@user.*` and `@session.*`, is decided on the server: a reader it fails for never gets what it holds.

The app's shell comes first, then each plugin's, in the order they run. An action name, a field to fill in or an address parameter to redeem that two of them hold stops startup, naming both. With `createAdmin` directly, pass the export as `shell`; `configExports` gives it, and refuses a config that exports two.

## Actions

The shell's actions are buttons in the top bar for the app itself, on no record: `a.link(name, { label, href | to })`, a real link that opens an `https:` page in a new tab, and `a.flow(name, { label, steps })`, a [flow](/reference/dialogs/#flows) of API function calls that may end with a [go step](/reference/dialogs/#going-where-a-call-says). A flow's slots read only what an earlier call answered, `{{@data.<name>.<key>}}`. It opens no dialog and asks nothing first, since no resource is around it.

An action's `when` reads only the reader: `@user.roles`, `@user.id`, `@user.organization_id` and [session facts](#session-facts). The server decides it for each caller, so `/api/meta` gives a caller only the actions whose `when` holds for them, without the condition, and leaves out a flow whose functions they may not call. A `when` that names a record's field, a count or the time stops startup.

## The sign-in page

`signIn` takes what the sign-in page offers before anyone signs in. It is the same for everyone, served in the sign-in status (`GET /api/auth/status`, as `signIn`).

| `signIn` | |
| --- | --- |
| `prefill` | The form's `email` and `password`, filled in as the page opens, such as a demo app's shared account. What someone types replaces them. |
| `redeem` | `{ param, function }`, or a list of them: a one-time code in the page's address, such as `?access=<code>`. |
| `notice` | `{ text, links? }`: a line above the form, with `https:` links as buttons under it that open in a new tab. |

With a code to redeem in the address, someone signed out does not see the sign-in page: the page takes the code out of the address and posts `{ code, path }` to the [API function](/guides/api-functions/) `function`, `path` being the page it was opened on without the code. The function answers `{ url }`, an `https:` URL or a path of the app, and the page goes there, such as to the identity provider's sign-in that trades the code. Only the page spends the code, never a link preview, and it does so once. A function that refuses the code says so above the sign-in page. Someone signed in has nothing to trade: the code only leaves the address. The function must be `public: true`, as nobody signed out could call it otherwise, and startup stops on one that is missing or not public.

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

<gap>A shell cannot add to the side panel or replace the logo, because shell regions for them are not implemented.</gap>

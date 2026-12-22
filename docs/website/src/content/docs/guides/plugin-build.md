---
title: Moving off client code
description: Take an app that had a protobase.ui.tsx, or loaded client plugins, to config and server code, piece by piece.
---

An app ships no code to the browser any more: `protobase.ui.tsx`, `defineUi`, `definePlugin`, the client plugin build and loader, and `PROTOBASE_PLUGINS` are gone. The admin app draws each app from `/api/meta` alone. This guide takes each piece a `protobase.ui.tsx` held to what replaces it; the [changelog](https://github.com/PrototeamHQ/protobase/blob/main/CHANGELOG.md) lists the same steps.

## 1. Find what moves

```sh
grep -rnE "component\(|d\.custom|l\.custom|i\.custom|\.record\(\{ *component|a\.action\(|\.widget\(|titleFrom\('|marks: '|dropRules|boardDrops|beforeSignIn|fileViewers|definePlugin|defineUi|plugins:" config protobase.ui.tsx protobase.config.ts
```

## 2. Move each piece

| Before | After |
| --- | --- |
| A custom component, `component('Name')` with React in `protobase.ui.tsx` | A [named tree](/reference/layouts/#named-trees) of blocks, `tree('Name', { needs }, body)`; a heavy visual no block draws, a [frame element](/reference/frames/) |
| `d.cards(fields, { card: component('Card') })` | `d.cards(fields, { card: <tree> })` of the [card blocks](/reference/ui-config/#card-trees) |
| `d.custom(Component, …)` | A built-in display (cards, board, map, calendar, timeline), or `d.frame(...)` |
| `l.custom(Component, …)` | `l.blocks(<tree>)` |
| `.record({ component })` | `view.recordPage(<RecordPage>…)`, or `.record({ focus: true, tree: <FocusPage>… })` |
| A field type with `display` and `editor` components | A [format](/reference/ui-config/#names-and-columns), relation [`choices({ filter })`](/reference/ui-config/#relation-choices), or a frame element with `needs: 'form'` |
| `fileViewers` | The built-in viewers (PDF, images, HTML, Markdown), or a frame element with `needs: 'file'` |
| `a.action(name)` with a handler | `a.update`, `a.create`, `a.remove`, `a.link` (`mailto:` included) or `a.flow` with `call` and `go` steps; the code moves to an [API function](/guides/api-functions/) |
| An action input with `kind: 'custom'` | A built-in input of the dialog, or a dialog layout |
| `titles` rules, `.titleFrom('rule', …)` | `.titleFrom((r) => r.reader_field)` of a [reader field](/reference/data-config/#reader-fields); `members` stays built in |
| `marks` hooks, `nav.recent.marks: 'name'` | `nav.recent.marks: { strong, count, label, person }` naming reader fields |
| `presence` | The realtime relay's presence |
| `dropRules`, `drag.rule: 'name'` | `drag.rule: '<function>'`, an API function that answers where a row lands ([Drop rules](/reference/ui-config/#drop-rules)) |
| `boardDrops`, `drag.board: 'name'` | `drag.board: { calls: { <column>: { call, undo? } } }` ([Board drops](/reference/ui-config/#board-drops)) |
| `shell.actions`, `shell.rightPanel`, `shell.logo`, `shell.bell` | `shell({ topBar, banner, actions })` trees ([The shell](/reference/shell/)); the built-in logo and bell |
| `beforeSignIn` | `shell({ signIn: { prefill, redeem } })` |
| A client plugin, `PROTOBASE_PLUGINS`, `PROTOBASE_PLUGINS_BEFORE_SIGN_IN` | A [server plugin](/reference/server-plugins/), `serverPlugins` and `PROTOBASE_SERVER_PLUGINS` |
| `GET /api/meta/texts/{namespace}`, the client's `texts()`, `useTranslation` | A [`<Trans>`](/reference/layouts/#texts-in-the-readers-language) in the tree; the messages the caller's trees name are in `/api/meta`'s `texts` |
| `extends: [pdfViewer]`, `extends: [imageViewer]` | Nothing: drop `@protobase/pdf-viewer` and `@protobase/image-viewer` from `package.json` |
| Tailwind classes of your own in trees | Classes of the shell's stylesheet only ([App pieces](/reference/custom-components/#the-look)) |

## 3. Remove the client code

Delete `protobase.ui.tsx` and the components it exported, and drop `@protobase/pdf-viewer` and `@protobase/image-viewer`. `@protobase/ui` exports only what a host page mounts: `App`, the sign-in page's pieces, the connect guard and the shell's events.

## 4. Check it

`protobase dev`, `protobase serve` and `protobase doctor` stop on anything left as the app starts, so run one of them before you deploy, as `protobase build` does not start the app: an unknown block, a class the shell has not, a widget that is no built-in field type, a drop rule or board call naming no API function, a title rule other than `members`, and a mark naming a hook.

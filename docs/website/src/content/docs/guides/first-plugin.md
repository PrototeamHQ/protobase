---
title: Your first plugin
description: Write a server plugin that adds a page, an action and a reader field to any app that runs it.
---

Sam's team wants a review page in every app that has `tasks`: the open tasks, the large ones marked, and a flow that sends a task to review. Written in one app's config, it would be that app's alone. Written as a [server plugin](/reference/server-plugins/), it is a package every app lists, run on the server as the app starts and checked as the app's own config is. Nothing of it runs in the browser.

## 1. A folder for the plugin

A plugin is a package whose module's default export is `defineServerPlugin(...)` from `@protobase/server`:

```
review-tools/
  package.json
  index.tsx
```

## 2. What it adds

```tsx
/** @jsxImportSource @protobase/layout */
import { z } from 'zod'
import { Field, Page, RecordCard, Show, Text, page, tree } from '@protobase/layout'
import { f } from '@protobase/schema'
import { defineServerPlugin } from '@protobase/server'

const ReviewLine = tree('ReviewLine', { needs: 'record' }, (
  <>
    <Text>{'{{title}}'}</Text>
    <Show when="is_large = true"><Field source="estimate" /></Show>
  </>
))

export default defineServerPlugin({
  name: 'review-tools',
  settings: z.object({ largeFrom: z.number().default(8) }),
  contribute: ({ settings }) => ({
    pages: [page('review', <Page title="Review"><RecordCard resource="tasks"><ReviewLine /></RecordCard></Page>)],
    readerFields: { tasks: { is_large: { field: f.boolean(), reads: ['estimate'], compute: (tasks) => tasks.map((task) => Number(task.estimate) >= settings.largeFrom) } } },
  }),
})
```

[What a plugin adds](/reference/server-plugins/#what-a-plugin-adds) lists every key: views, pages, dialogs, actions and flows, field hints, API functions, reader fields, frame pages, shell trees and session facts. Its trees use the shell's classes only, as the app's do.

## 3. Load it into the app

```ts
// protobase.config.ts
export default defineConfig({ serverPlugins: [{ package: 'review-tools', settings: { largeFrom: 5 } }] })
```

The server runs it as it starts: a name the plugin adds that the app has, a field it reads that `tasks` lacks, or a class outside the shell stops startup, naming the plugin. `/api/meta` prunes the review page for each caller as it prunes the app's own.

## 4. Ship it

Publish the package, or keep it in the project. A host that runs it in every app lists it in `PROTOBASE_SERVER_PLUGINS`. A new Protobase release may change how config is written below 1.0; the changelog says how, as it does for an app.

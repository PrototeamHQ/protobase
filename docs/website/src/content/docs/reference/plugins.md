---
title: Plugins
description: Pieces shared across apps, run on the server and added to each app's config as it starts.
---

A plugin is a [server plugin](/reference/server-plugins/): a module with one `defineServerPlugin(...)` default export that adds to an app's config as the server starts, before anything checks, plans or serves it. It adds what the config already holds, as data, such as views, pages, dialogs, actions, flows, field hints, named trees, shell trees and frame pages, and code that runs on the server, such as API functions, reader fields and session facts. What it adds goes through every startup check the app's own config does, and `/api/meta` prunes it for each caller. Nothing of it runs in the browser: the admin app is the same for every app, and draws a plugin's pieces as it draws the app's own.

Plugins and their dependencies are trusted code: they run in the server with the app's database. Run only plugins you trust.

[Your first plugin](/guides/first-plugin/) writes one, step by step.

## Loading

An app runs the plugins its config lists in `serverPlugins`, each a package of the project or a module's absolute path with its settings, then those a hosting platform lists in `PROTOBASE_SERVER_PLUGINS` for every app it runs. See [Loading](/reference/server-plugins/#loading).

## A plugin's look

A plugin's trees take the classes of the shell's stylesheet only, as the app's do (see [App pieces](/reference/custom-components/#the-look)). A visual that no block draws, such as a chart of its own, is a [frame element](/reference/frames/) the plugin builds and names under `frames`.

## Versions

A plugin is built against the `@protobase/server` and `@protobase/layout` of the release it supports, as an app's config is. Below 1.0 a new minor version may change how the config is written, which the [changelog](https://github.com/PrototeamHQ/protobase/blob/main/CHANGELOG.md) says with the steps to follow.

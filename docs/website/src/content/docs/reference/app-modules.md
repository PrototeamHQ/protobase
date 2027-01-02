---
title: App modules
description: Add a typed module from a package or from source in your app, record its migrations, and customize it in your app.
---

## Select and configure

[Ready-made modules](/modules/) lists the modules Protobase publishes, with what each gives an app. Install the package with your package manager and call its constructor in `protobase.config.ts`.

```ts
import { defineConfig } from '@protobase/config'
import { bookmarks } from '@example/tools'

export default defineConfig({ modules: [bookmarks({ titleLabel: 'Saved link' })] })
```

A package can export several constructors at one release version. A module's identity is `package/module-id`, such as `@example/tools/bookmarks`. Build, dev, migrate, migration, types and doctor use the selected modules.

```sh
protobase types
protobase migration
protobase migrate
```

Option values such as `'Title' | 'Saved link'` are plain strings. Doctor checks all selected modules' options at once, including unknown options and values outside the allowed choices. Pass `--json` to read module option and requirement errors as JSON on stderr. A single check keeps its `module_options` or `module_requirements` code. When `module add` reports several checks together, `code` is `module_addition` and each entry in `issues` identifies its `module` and `kind` (`option`, `module`, `app_setting` or `target` for a target it could not resolve).

A module can require another module and give a reason and a version range. List that dependency explicitly, or set the named binding option to an app resource backed by a compatible table when the module supports one. The enabled module remains responsible for using that resource and its table in its config and SQL. Requirements between modules from the same package install check selection alone. An ejected copy participates with its original package version, so a newer module can reject it if its declared range no longer fits.

## Generate an app

`generateApp` from `create-protobase` makes a project without prompting. It returns a `Map<string, string>` of relative paths to file contents. Give it a `targetDir` to also write the files into an empty or new folder.

```ts
import { generateApp } from 'create-protobase'

await generateApp({ name: 'my-app', modules: [], targetDir: './my-app' })
```

An empty selection gives you the same [scratch app](/getting-started/#start-an-app) as the command. The command also prepares a local database and a fresh secret. A program supplies `DATABASE_URL`, `PROTOBASE_URL` and `PROTOBASE_SECRET` at deployment. Run `bun install --frozen-lockfile`, `bun run typecheck`, `bun run db:migrate` and `bun run doctor` before `bun run build` and `bun run serve`.

For modules, prepare a standalone scratch directory once for the release. For example, generate `./catalog` with an empty selection as above, then run `bun add @example/tools` in that folder. Keep its `bun.lock` and installed packages together. Install published versions from a registry so the project can install on another machine. The generated manifest keeps the lockfile’s explicit `trustedDependencies`. Use trusted module packages because their constructors run during generation.

```ts
const files = await generateApp({
  name: 'reading-list',
  packagesDir: './catalog',
  modules: [
    { target: '@example/tools/bookmarks', options: { titleLabel: 'Saved link' } },
  ],
})
```

List each module with its own options, including dependencies. Supply any required app settings as JSON values in `settings`. The generator uses the same editor and checks as `protobase module add`. It reports missing modules, invalid options and unmet settings together before writing to the destination. It records the initial framework snapshot, the selected modules' settings and their SQL migrations.

The release ships the app lockfile. With `packagesDir` the entire prepared dependency set and its lockfile go into the project, and only the selected modules are enabled. Generation needs no registry access or warm package cache. Reuse the same release, installed packages and inputs to reproduce the files.

## Keep settings across updates

Updating a module brings its fixes and new features without changing how an installed app already works. A changed default applies to new installations. An installed app keeps its saved choices.

`protobase migration` saves each module's declared kept defaults in `protobase.snapshot.json`. When an update adds a kept option to an installed module, the migration saves that option's `existingDefault`. The app uses the value in its constructor options when given, then the saved value. The migration prints newly saved values and shows how to opt into any current default that differs. Commit the snapshot with the numbered migrations and run `protobase migrate` before serving the update.

Disabling a module or ejecting a local copy keeps its saved settings. The migration that forgets the module when dropping its tables clears them. Selecting the module again starts a fresh installation.

A breaking release may retire an option value or remove an option. If the snapshot holds a retired value, doctor, migration, migrate and build report it and list any remaining named choices. Set a supported value in the module's constructor options in `protobase.config.ts`, then run `protobase migration` to replace the saved value. If the release removes the entire option, remove it from the constructor options if present and run `protobase migration` to clear its record. Migration prints both kinds of change. Doctor, migrate and build require the updated snapshot. Eject the module while still on the old version to keep its old behavior.

Settings belong to each individual module. For a group, the snapshot holds the kept options of each selected member. A kept option that contains a nested object or array stores its entire declared default as one value. A constructor option overrides that value as a whole. Migration saves declared defaults and explicit replacements for retired kept values. Group switches and ordinary options stay in the app config. Keep only public JSON options. Leave secrets and functions out of the kept declarations. Protobase rejects a kept value that cannot be represented as JSON.

## Use a group

A group is a function that returns an array of modules. For example, a package could export `catalog({ collections: true, entries: true })`, which returns both modules and a third module that relates them. Its options can accept the individual module's options or an already configured module, allowing a local copy to replace one member. The array can sit directly in `modules`. If a module is selected twice with identical options it is included once. Doctor warns when selected modules declare a link they can use together and the link is missing.

## Manage the selection with the CLI

```sh
protobase module options @example/tools/bookmarks --json
protobase module add @example/tools/bookmarks --options '{"titleLabel":"Saved link"}'
protobase module list --json
protobase module configure @example/tools/bookmarks --options '{"titleLabel":"Title"}'
protobase module eject @example/tools/bookmarks
protobase module remove @example/tools/bookmarks
```

Install module packages with your package manager before running `add`. If a selection has missing or incompatible requirements, the command lists them together and leaves the config unchanged. To enable modules that depend on each other, pass all their IDs to a single `add` command. Use the config file to pass different options to each of those constructors.

`options` reads package metadata from the install or registry. `list` shows enabled modules, including members returned by groups, and modules available from installed packages. `configure` replaces the options object and checks the resulting module options. The editor handles direct `export default defineConfig({ ... })` with a literal `modules` array. If the editor cannot make the requested change, it prints the edit to make.

`eject` copies source into `modules/<package>/<id>/` and switches to that source, even if a module dependency is missing. It leaves the package installed for other modules and code that imports it. It can replace a group member when the option selecting it has the module's ID as its name. Use the exported constructor from the copy when a group uses a different option name. If an inferred option matches an environment value, the command asks you to read that option from the environment in the local constructor call.

Module config edits and migration generation share a lock in the checkout's ignored `.protobase/` folder. A plain `migration --custom` that writes only SQL can use a writable `--dir` from a read-only checkout.

## Extend a resource

Export `extendResource()` from the app's or module's `config/index.ts`. Use the resource's declared name. Fields use the usual `f` builders, with optional display hints in `fieldViews`. Buttons use the view's action builders, and record items use `l.section` for contributed fields and `l.related` for related lists. Protobase appends the buttons and sections to the resource's default view. Where that view has another record page, such as a conversation or a [focus page](/reference/ui-config/#focus-pages), the sections are on the record's standard page, at `?standard=true`. Export a default view with `view()` if the resource has no view yet and the extension adds buttons or sections.

For example, the app can add a purchase reference to the invoices module.

```ts
// config/index.ts
import { extendResource, f, l } from '@protobase/schema'

export const invoiceReference = extendResource('invoices', {
  fields: { purchase_reference: f.text().optional() },
  fieldViews: (field) => [field('purchase_reference').label('Purchase reference')],
  layout: (field) => [l.section('Purchasing', [field('purchase_reference')])],
})
```

`columns: (field) => [field('purchase_reference')]` also shows it in the default view's table and in the lines edited on a parent's page, last or before the column `columnsBefore` names.

Add the column in an app migration, for example `alter table invoices add column purchase_reference text;`.

A linking module can add to both resources. Declare requirements on the quotes and invoices modules in its manifest, and select all three constructors in the app. A group can return those same selections.

```ts
// modules/quote_invoicing/config/index.ts
import { extendResource, f, l } from '@protobase/schema'

export const invoiceQuote = extendResource('invoices', {
  fields: { quote_id: f.relation('quotes').optional().filterable() },
  fieldViews: (field) => [field('quote_id').label('Quote')],
})

export const quoteInvoices = extendResource('quotes', {
  actions: (a) => [a.create('make_invoice', {
    label: 'Make invoice',
    resource: 'invoices',
    values: { quote_id: '{{id}}', description: '{{description}}' },
    open: true,
  })],
  layout: () => [l.related('Invoices', { resource: 'invoices', field: 'quote_id', columns: ['description'] })],
})
```

The linking module supplies its own SQL step, after the steps that create both tables.

A module whose options name the resources it extends cannot know their modules. It returns those names as `extends` from its setup function, in place of requirements, such as `(options) => ({ extends: options.resources, resources: () => ... })`.

```sql
-- modules/quote_invoicing/migrations/002_quote_link.sql
-- protobase:additive
alter table invoices add column quote_id integer references quotes;
create index invoices_quote_id on invoices (quote_id);
```

Run `protobase types` to include the new fields in typed layouts. Run `protobase doctor` to check the targets, field references and duplicate names and columns. The resource's access rules still govern its fields, and the action creates the invoice through the invoice resource's usual access checks.

Use nullable columns or database defaults for module additions so the original resource can still create records after you disable the contributor. Disabling it removes its fields, actions and sections from the app. A later explicit migration can drop any columns it left behind.

## Customize a local copy

Copy the module's source folder into your app and import the constructor from the local folder. Keep its package, ID and version so the app recognizes the installed schema and numbered steps. You can make this change while a dependency is missing, then edit the copy's requirement and the code that uses it. When a group accepts a configured module, pass the local constructor's result in the group's option.

To disable a module, run `module remove`, remove its constructor from `modules`, or switch it off in the group. If a CLI removal would also disable other modules, the command lists every affected module and leaves the config unchanged for you to edit. Disabling a module keeps its tables, migration files and initialization record. To drop its tables after the updated app has stopped using them, write an explicit migration with `protobase migration --custom drop_bookmarks --forget-module @example/tools/bookmarks`, fill in the SQL and apply it in a later update. The numbered migrations remain in history. If you select a forgotten module again, `protobase migration` records a new installation after the drop.

If that command reports an unfinished draft, save any SQL you added, delete the named migration and its `.after.sql` companion if present, and run the command again.

## Write a module

Put the constructor in `module.ts` at the package root or at `modules/<id>/module.ts` in a package that holds several modules. It uses one schema for typed options, runtime validation and the published option schema.

Declare options in an object or a union of objects. <gap>Module option schemas cannot use intersections because validation checks each option against one declared shape.</gap>

A module can declare named jobs, write hooks and media types in its config. It can contribute resources, views, roles, functions, job implementations, derived values, named write hooks, workflow plugins, assistant tools, MCP tools, translations, frames and migrations. Put app-wide settings and their convention files in the app, including sign-in, storage providers, audit delivery, the error hook, webhook owner roles, workflow saver roles and notification stores and senders. Declare [required app settings](#require-app-wide-settings) in the module's setup.

```ts
// modules/bookmarks/module.ts
import { defineModule } from '@protobase/config'
import { f, resource, view } from '@protobase/schema'
import { z } from 'zod'

export const bookmarks = /* @__PURE__ */ defineModule(
  import.meta.url,
  { id: 'bookmarks', package: '@example/tools', export: 'bookmarks', version: '1.0.0', protobase: '^0.159.0' },
  z.strictObject({ titleLabel: z.enum(['Title', 'Saved link']).default('Saved link') }),
  ({ titleLabel }) => ({
    resources: () => {
      const bookmarks = resource('bookmarks').table('bookmarks')
        .fields({ id: f.integer().readOnly().dbDefault(), title: f.text() })
        .primaryKey((r) => r.id)
      return {
        bookmarks,
        bookmarksView: view<typeof bookmarks>('bookmarks').fields((r) => ({ title: r.title.label(titleLabel) })),
      }
    },
  }),
  // The new default is already in the schema. Existing installations used "Title".
  { titleLabel: { existingDefault: 'Title' } },
)
```

The last argument lists the options whose defaults are kept. Their current defaults come from the same Zod object that types the constructor and checks configured and saved values. For a new module, a kept option can have an empty declaration such as `{ titleLabel: {} }`. When adding one to a published module, declare the value that preserves behavior for existing installations and keep that `existingDefault` available for apps that skip versions. Remove a declaration from the last argument to clear its saved value on the next migration while keeping the option in the schema. In the module's release tests, call `checkModuleSettings(previousManifest, bookmarks.manifest)` with the last published manifest to catch a newly kept option that lacks an existing default.

```sql
-- modules/bookmarks/migrations/001_create.sql
-- protobase:additive
create table bookmarks (
  id integer generated always as identity primary key,
  title text not null
);
```

Export the constructor from the package's main entry. Keep each module's folder self-contained so local imports work after ejection. Publish the readable folders the module uses, including `config/`, `functions/`, `jobs/` and `migrations/`. Set the constructor's version to the package's release version. Before 1.0, a caret range stays within one minor, so authors of separate module packages can widen the supported range or release again for each Protobase minor. A local app can import the constructor directly from its folder.

To make the module discoverable by the CLI, put `bookmarks.manifest` in the `protobaseModule` array of `package.json` before publishing. `protobase module manifest ./modules/bookmarks` prints the entry. An optional `description` in the constructor's metadata says what the module gives an app and when it fits, in one or two sentences.

`protobase migration` copies each enabled module's SQL into the app's numbered migrations with its origin and records module versions and kept settings in `protobase.snapshot.json`. Commit both. Use phase numbers in the source files, such as `001_create.sql` and `002_links.sql`, so tables can be created before foreign keys. Kept options are for appearance and behavior. Give every installation the same schema steps. A module can render a step with its configured options, for example to bind it to a table the app declares. The recorded SQL must stay the same. A bundle refuses to serve if its options render different SQL from the options used to build it. Put changes in a new module step or app migration. Apply the app's migrations with `protobase migrate` before serving the update.

### Require app-wide settings

Return `appSettings` from the module's setup. Give each requirement a dot-separated config `path` and a `reason`. With a `value`, each named object key must match recursively and scalar and array values must match exactly. Without a `value`, the setting must be enabled. An `example` shows one way to enable it. Use public values and examples because they appear in the error.

```ts
export const reminders = defineModule(
  import.meta.url,
  { id: 'reminders', package: '@example/tools', export: 'reminders', version: '1.0.0', protobase: '*' },
  z.strictObject({ inbox: z.boolean().default(true) }),
  ({ inbox }) => ({
    appSettings: inbox ? [{
      path: 'notifications',
      reason: 'Reminders appear in the inbox.',
      example: {},
      option: 'inbox',
    }] : [],
  }),
)
```

Doctor reports `@example/tools/reminders needs notifications to be enabled (found missing). Reminders appear in the inbox.` It shows how to add `{ notifications: {} }` to `protobase.config.ts`, set `inbox: false`, or edit the requirement in an ejected copy.

Commands and bundle startup check the resolved app config, including environment values and config defaults. Doctor lists unmet module and app setting requirements together and names the modules whose requirements conflict. With `--json`, app setting issues have the kind `app_setting` and include the module, path, reason, needed value and steps. The report describes the status of the app's setting without printing its value.

#### Conditional app settings

Use `when` to check a requirement only if another app setting matches. Use `unless` to skip it if another setting matches. Both take a `path` and an optional `value` with the same matching rules as the requirement. If you give both conditions, `when` must match and `unless` must fail for the requirement to apply.

This requirement asks for a people directory in apps where organizations are off, including apps that leave the switch at its default.

```ts
{
  path: 'auth.people',
  reason: 'People need a directory in a single workspace.',
  example: ['editor'],
  unless: { path: 'auth.organizations.enabled', value: true },
}
```

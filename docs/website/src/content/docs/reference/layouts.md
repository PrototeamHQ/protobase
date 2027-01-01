---
title: Layouts
description: Pages of your own, such as a dashboard, and parts of record pages from JSX layouts, with the element tree they compile to and how data, conditions, actions and access work in them.
---

A composed page is a layout file in the config, written in JSX and compiled to plain data. The server checks it against the resources, serves it to each user in `/api/meta` without what they may not see, and the admin renders it from blocks that read the regular API. [Your first composed page](/guides/first-composed-page/) builds one step by step; this page is the reference.

## Setup

A layout file is `.tsx` and starts with the JSX import source:

```tsx
/** @jsxImportSource @protobase/layout */
import { Page, Stat, page } from '@protobase/layout'

export const overview = page('overview', <Page title="Overview"><Stat label="Orders" resource="orders" /></Page>, { nav: { group: 'Sales', order: 0 } })
```

The comment makes `@protobase/layout/jsx-runtime` compile the file instead of React's runtime, and it is how the build recognises a layout file, so every layout file needs it. Export the page from `config/index.ts` like a resource or view, for example `export { overview } from './overview/page'` in `config/index.ts`; `configExports` tells pages from views.

`page(name, tree, options?)`:

| | |
| --- | --- |
| `name` | The address: the page is at `/<name>`, beside the resources, so a resource may not have the same name. Lowercase first letter, then letters, digits and dashes. |
| `tree` | One `<Page>` element. |
| `options.nav` | `{ group, order, hidden }`, as for views. A page without a group is in "Pages"; groups that hold pages come first in the sidebar. |
| `options.icon` | One of the [user menu icons](/reference/user-menu/), or `layout-dashboard` (the default). |
| `options.roles` | Only users with one of these roles get the page. Without it, everyone who can sign in does. |

A page can also sit in the [user menu](/reference/user-menu/) with `m.page(name)`; it then leaves the sidebar. The admin opens on the first entry of the sidebar as the user sees it, so on the first page there in `nav.order`, not the first page the config exports: `config/index.ts`'s exports are in alphabetical order.

## The element tree

Every element compiles to `{ type, props, children }`, and a [frame element](/reference/frames/) also carries `custom: true`:

```json
{
  "type": "Page",
  "props": { "title": "Overview" },
  "children": [{ "type": "Stat", "props": { "label": "Orders", "resource": "orders" }, "children": [] }]
}
```

Children are elements and text. `null`, `undefined` and booleans render nothing and numbers become text, as in React, so `{isBeta && <Card />}` and `.map()` over a constant list work. Fragments are flattened. An element may be a prop value too: `actions={<Action name="cancel" />}` or a list of them.

A [frame element](/reference/frames/) declared with a `fallback`, and a `Graph` given one, carries it on each of its elements as `fallback`, elements and text like children, or `[]` to draw nothing:

```json
{ "type": "SeatChart", "props": {}, "children": [], "custom": true, "fallback": [{ "type": "Progress", "props": { "label": "Seats", "value": "seats_used", "max": "plan.seats" }, "children": [] }] }
```

A client that cannot draw the element, such as one that shows text only, draws the fallback instead, and the checks read it like the rest of the tree.

## Text form

Every layout block renders to Markdown text through one shared function, `renderText`, built up from its children. It is the last-resort form of a page, for a client that draws no blocks and for MCP clients and LLMs. Each element's text is made from its children's text, already rendered: a container such as `Grid`, `Box` or `Tabs` reads as its children in order with a blank line between them, and text and links run on in one line as they do on the web.

```tsx
import { Field, Page, renderText } from '@protobase/layout'

renderText(<Page title="Order"><Field source="status" /></Page>, {
  record: { status: 'in_progress' },
  fields: { status: { label: 'Status', valueLabels: { in_progress: 'In progress' } } },
})
// # Order
//
// **Status**: In progress
```

| Option | |
| --- | --- |
| `record` | The record around the tree. `Field`, the [field components](#field-values), `Diff`, `Stat field`, `Progress`, `Show` conditions and the `{{field}}`s of addresses read it, through relations as nested objects (`plan.name`); a count a condition names, such as `billing_profiles.count`, is a key of its own. The `{{path}}`s of props read it too. Without it, a field reads as its label alone, a condition as holding (a `Show` reads as its children, a `Switch` as its first `Match`), a prop's `{{path}}`s as empty, and addresses keep their `{{field}}`s. |
| `fields` | Per field path, its `label` and the `valueLabels` its enum values read as; a field without a label reads under its path. |
| `records` | Per `RelatedList`, `LinkedRecords` or `LinkedRecord` element and the record around it, the records it holds, which you loaded; its `RecordRepeater` then reads as its children once per record, in that record, and an empty list as its `empty`. Without it, the block reads as a link to its records. A `FieldItems` reads its items from the record around it. For a `RecordCard`, its record, which its children read; for a `CardRow`, its records, its children once per record. For a `Table` with `select`, the row chosen, and for a `Timeline` with `select`, the chosen bar's first record, whose record its children read; without it they read as nothing. It gets the element, the record around it and the element's place in the tree, the pointer the [read plan](#how-a-page-reads-its-data) names its block by. |
| `params` | The [page parameters](#page-parameters) the page's address holds, such as `{ window: '30d' }`, which `@params` and the `SelectInput`s read, each held to its choices. |
| `reader` | What the session says of the person reading, `{ id, roles, organization_id }`, which [conditions on the reader](#conditions-on-the-reader) read. Without it, a condition that names `@user` reads as holding, and one of an `Action`'s `disable` as not, so its button reads as enabled. |
| `tables` | Per `Table` or `Timeline` element, its place in the tree, the record around it and the records of the list around it (which a table without `resource` shows), the records it shows and its columns (`{ columns: [{ name, label, title?, badge?, valueLabels? }], rows }`), which you loaded; the table then reads as its heading and a Markdown table. Without it, a table reads as its heading. A `Timeline` reads the same way, a row per segment, its columns its `lane`, `bar`, `color`, `start` and `end` fields. |
| `locale` | The reader's locale, such as `nl-NL`, in which [field components](#field-values) without `locales` format numbers and dates; the runtime's default when omitted. |
| `basePath` | What links start with, such as `https://example.com/admin`. |
| `forms` | Text forms by block type, over the built-in ones. |
| `models`, `labels` | The app's resources by name, and per resource its fields' labels and value labels, which a [`Graph`](/reference/blocks/#graph)'s text form and a frame element's read its records with. |
| `planned` | Per read of the page's plan, by its block's place in the tree with `#<part>` for a block's other reads (`/children/0#edges`), and the record around it, the records it holds; `pageText` gives it, so a frame element's text form reads its own reads' records. |
| `screen` | The state of the [list page](/reference/ui-config/#the-list-page) or [record page](/reference/ui-config/#the-record-page-as-a-tree) the tree draws, which their blocks read as: `{ list }` with its `title`, `help`, `filters`, `search`, `sort`, first records as a `table` and `total`, or `{ record }` with its `title`, `items` (the view's layout), each related item's first records (`related`), `history`, `comments`, `actions` and `timestamps`, which `page_text` leaves empty. Without it, those blocks read as nothing. The MCP tool [`page_text`](/reference/mcp/#screens-as-text) gives it. |

A heading reads at its level: a `Page` title as `#`, a `Tab` label as `##`, and the title of a `Card` and of a data block as `###`, the data block's linked to its records' list as it filters them. A field's value reads as its enum label, a list as its items, and JSON as a code block. A table's records read as a Markdown table: a header row of labels, a separator row and a row per record, its columns most important first by the same rule a [phone](/reference/blocks/#columns-on-a-phone) uses, each cell on one line with its pipes escaped. `tableMarkdown` gives the same table for records you hold yourself.

A text form of your own is a function from its element and its children's text to Markdown. It can use the default as it is (`childrenText`), wrap a built-in form from `textForms`, or rework the children's text, such as a horizontal line between them:

```ts
import { childrenText, markdown, renderText, textForms, type TextForm } from '@protobase/layout'

const ruled: TextForm = ({ children }) => markdown.blocks(children, '\n\n---\n\n')
const noted: TextForm = (context) => `${textForms.Card!(context)}\n\nUpdated hourly.`

renderText(tree, { forms: { Grid: ruled, Card: noted, SeatChart: childrenText } })
```

A frame element reads as its fallback when it declares one, and otherwise as what it holds, unless `forms` names it.

### A page's text with its records

`pageText` reads a page's records itself: it starts every read of the page's [read plan](#how-a-page-reads-its-data) at once through the `read` you give it, which makes one read as the reader, such as a list or an `:aggregate` of the API, and once they are all back renders the text form with them. A `RecordCard` reads as its record, its header `actions` too, a `CardRow` as its records, a `Table` as a Markdown table of its rows, one without `resource` of the list around it, and a related list as its records, each nested list under its own record. The record you pass as `record` is the page's own, whose key fills `{{@root.…}}`. A read that fails leaves its block as it reads without records, a link to them.

```ts
import { pageText } from '@protobase/layout'

const text = await pageText(page.tree, page.reads, {
  read: async (read) => ({ rows: (await client.list(read.resource, { filter: read.filter, orderBy: read.orderBy, pageSize: read.pageSize, fields: read.fields, limitPer: read.limitPer })).items }),
  labels: { workers: { name: { label: 'Name' } } },
  params: { window: '30d' },
})
```

It takes the options of `renderText` but `records`, `tables` and `planned`, and `labels`: per resource, its fields' labels and value labels, which its tables' headers and cells read. A count's `read` gives `{ rows: [], total }`, and a count per record around it, an `:aggregate`, its groups as rows `{ value, count }`.

<gap>A `Stat` count, a `Chart`, a `RecordCards`, a `RecordRow` or a `Thread` cannot read its records in `pageText` because their text forms for planned records are not implemented.</gap> <gap>A path in the text form cannot read a record further out than the nearest, such as `../id`, because a stack of records in the text form is not implemented.</gap> A `Thread` holding the elements of [`threadItemNodes`](/reference/blocks/#tool-calls) reads as its messages and calls. <gap>A data block other than a `Table`, a `RecordCard`, a `CardRow`, a `Thread` or a list block cannot list records you pass because its text form for records is not implemented.</gap> <gap>A field's text form cannot apply its `format`, such as a relative time, because formatting in the text form is not implemented.</gap> <gap>MCP clients cannot read a composed page's text form because `page_text` serves only list and record pages.</gap>

## What a layout may hold

A prop is a string, a finite number, a boolean, `null`, or an array or plain object of those (elements included). It is JSON in the end, so the rules are checked twice:

- **At build time.** `protobase build` and `protobase dev` read every file with the `@jsxImportSource @protobase/layout` comment and refuse a function, class or `new` value in a prop or child, and any call to a hook (`useState`, ...), with the file, line and column. Two kinds of arrow are data and pass: a [filter's arrow](#the-condition-builder), and a [`Graph`](/reference/blocks/#graph)'s `edgeFilter`, `animated`, `dashed` and `dotted`, and a record block's child arrow or a `Graph`'s `node` in a [typed layout](#typed-layouts), each one expression, never a body of statements. No project code runs for this.
- **When the config loads.** The JSX runtime refuses anything else that is not plain data (a function in a variable, a `Date`, a `Map`, `NaN`), `page()` checks every element's props against its block (unknown, missing and mistyped props, children where none are allowed, elements that need a record outside one), and `createAdmin` checks every resource, field, filter, sort, action and condition against the models. Each problem names its place, such as `Page "overview": <Page> › <Table resource="invoices">: unknown column "amount" on invoices`.

Behaviour comes from [named actions](#named-actions); pieces of your own made of blocks from [named trees](#named-trees); a visual no block draws from a [frame element](/reference/frames/). See [App pieces](/reference/custom-components/) for which to use.

## Data

`Stat`, `RecordCard`, `Table`, `CardRow`, `RecordRow`, `RecordCards` and `Thread` read records of a `resource`. `filter` is AIP-160, exactly as the list API's `filter`, so a filter that works in the list's URL works here, or [the builder's arrow](#the-condition-builder), `filter={(f) => f.status.eq('open')}`, which writes that text. `sort` is a list of fields, each with `asc` or `desc` if it likes, `sort={['due_at', 'total desc']}`, the list API's `order_by` one entry at a time. `Thread` takes no `sort`: it orders its messages by its `time` field, newest first. `RelatedList`, `LinkedRecords` and `LinkedRecord` read records of their `reference` that the record around them points to or is pointed at by: see [related records](#related-records).

Every block's `filter`, a `Graph`'s `edgeFilter` and a `Thread`'s `calls` included, can read other resources with [`related()`](/reference/api/#filtering-through-related-records), as a view's list does, so a page counts and lists part of a resource without a resource of its own for it:

```tsx
<Stat label="Ready to start" resource="tasks" filter="NOT related(id, task_dependencies.task_id)" />
<Table title="Ready to start" resource="tasks" filter="NOT related(id, task_dependencies.task_id)" />
```

The config refuses one that names a resource or field the app does not have, and [`protobase doctor`](/reference/cli/#doctor) reports a missing index on either side. A caller who cannot read what it names gets the page without the block.

A `RecordCard` (its first match), a `LinkedRecord`, each card of a `CardRow` and each entry of a `RecordRepeater` hold a **record**. Inside one, `Field`, `Diff`, `Progress`, `Stat field`, `Show`, `Action`, `Call` and `ModalForm mode="edit"` work on that record, and a `RecordCard`'s header `actions` do too. A field name may follow relations: `company_id.city` is the city of the record's company, fetched like the record page fetches it and cached.

## Related records

A list's next pages, with `pagination="more"`, are a read of the list's own.

A record's related records repeat under it as a list: a `RelatedList` holds the records of another resource that point at it, a `LinkedRecords` the records whose keys a JSON field of it lists, and a `FieldItems` the items of a JSON list it holds. A `RecordRepeater` inside one draws its children once for each entry, with nothing around them, and a `Table` without `resource` draws the list as a table. A `LinkedRecord` draws the one record a field points at. They take the props and defaults of [react-admin](/features/compatibility/#react-admin)'s `RelatedList`, `LinkedRecords`, `FieldItems`, `RecordRepeater` and `LinkedRecord`, under names that say what each does.

```tsx
<RecordCard resource="tasks" recordKey="7">
  <FieldItems source="labels">
    <RecordRepeater><Field source="this" label={false} /></RecordRepeater>
  </FieldItems>
  <RelatedList reference="task_claims" target="task_id" sort={['claimed_at desc']}>
    <RecordRepeater>
      <Card title="Claim {{@index}}">
        <LinkedRecord source="worker_id" reference="workers" />
        <RelatedList reference="claim_steps" target="claim_id" perPage={10} empty="No steps yet">
          <RecordRepeater><Field source="name" /></RecordRepeater>
        </RelatedList>
      </Card>
    </RecordRepeater>
  </RelatedList>
</RecordCard>
```

Each entry is a record of the stack while its children draw, so `Field`, `Show`, `{{path}}` placeholders and nested lists inside it read it, and `@index`, `@first` and `@last` count its place in the list. A text item of a `FieldItems`, such as a label, is read as `this`; an object item by its keys, which no model describes, so the build does not check them, and it warns when an item's key could shadow a field of a record further out. A list ties itself to the record around it by a field of that record, its `source`; a `RelatedList`'s is `id` of the nearest record by default. A `RelatedList`'s and a `LinkedRecords`'s `filter` and `sort` are a data block's: AIP-160 text or the builder's arrow, and a list of fields. react-admin's objects are not taken: write `filter={{ status: 'open' }}` as `filter="status = 'open'"` and `sort={{ field: 'claimed_at', order: 'DESC' }}` as `sort={['claimed_at desc']}`. Without `sort`, such a list is in its key's order, descending, as react-admin's is. A `RelatedList`'s `pagination="more"` adds a button that reads the next `perPage` records into the same list. The [blocks reference](/reference/blocks/#related-records) lists every prop.

## Typed layouts

A layout written as a function of what it reads is typed by the app's resources: `layout()` draws a composed page's tree, and `recordLayout(resource, ...)` a record page's. Each runs its function once, as the config loads, and gives the same tree the JSX would, so the server checks, plans and serves it as any other.

```tsx
/** @jsxImportSource @protobase/layout */
import { Card, Page, Show, Table, Text, layout, now, page, recordLayout, RecordRepeater, RelatedList } from '@protobase/layout'
import { l, view } from '@protobase/schema'

export const today = page('today', layout(({ resources }) => (
  <Page title="Today">
    <Show when={resources.invoices.count.gt(0)}>
      <Table resource="invoices" filter={(f) => f.status.eq('open').and(f.due_at.lt(now().plus('7d')))} sort={['due_at asc']} columns={['number', 'due_at', 'total']} />
    </Show>
  </Page>
)))

export const tasksView = view<typeof tasks>('tasks').layout(() => [
  l.blocks(recordLayout('tasks', ({ data }) => (
    <RelatedList reference="task_runs" target="task_id">
      <RecordRepeater<'task_runs'>>{(run) => <Card title={`${run.outcome} of ${data.title}`} />}</RecordRepeater>
    </RelatedList>
  ))),
])
```

| | |
| --- | --- |
| `data` | The record page's record, in `recordLayout` only: `data.title` is the placeholder `{{title}}`, so `` `Runs of ${data.title}` `` is `Runs of {{title}}`. |
| `resources` | `resources.invoices.count` is how many `invoices` the user can see, for a [condition](#conditions). |
| A record block's child | A `RecordCard`, a `CardRow`, a `LinkedRecord` or a `RecordRepeater` takes a function of its record as its children, `(run) => ...`, and a [`Graph`](/reference/blocks/#graph) one of its node's record as its `node`. Inside it `run.outcome` is `{{outcome}}`, the page's record is `{{@root.title}}`, and a record further out is `{{../outcome}}`. |

With `.protobase/register.d.ts`, which `protobase types`, `dev` and `build` write from `config/index.ts` and `locales/` (see [`types`](/reference/cli/#types)), TypeScript checks the names against the app: `resource` against its resources, `columns`, `fields`, `sort` and the filter's fields against the resource's fields, `data` against the record's fields, and a [`<Trans>`](#texts-in-the-readers-language)'s key against its texts. Without the file, any name type-checks and the server checks them as it starts. Export a typed layout inside `page()` or a view, as above: a tree exported bare, `export const tree = layout(...)`, refers to its own type through the register, and TypeScript gives up on it.

### The condition builder

A filter's arrow and a typed layout's `when` write AIP-160 with one builder. A field compares with `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `in([...])`, `contains(value)` and `isNull()`, and conditions join with `.and(...)`, `.or(...)` and `not(...)`, bracketed where AND and OR mix:

| Builder | AIP-160 |
| --- | --- |
| `f.status.eq('open')` | `status = "open"` |
| `f.total.gt(100).and(f.paid.eq(false))` | `total > 100 AND paid = false` |
| `f.a.eq(1).and(f.b.eq(2).or(f.c.eq(3)))` | `a = 1 AND (b = 2 OR c = 3)` |
| `not(f.status.in(['done', 'held']))` | `NOT in(status, "done", "held")` |
| `f.owner.eq(null)`, `f.owner.isNull()` | `isNull(owner)` |
| `f.plan.name.ne('Pro')` | `plan.name != "Pro"` |
| `f.due_at.lt(now().plus('7d'))` | `due_at < now() + 7d` |
| `f.task_id.eq(data.id)` | `task_id = {{id}}` |
| `f.assignee_id.eq(user.id)` | `assignee_id = @user.id` |
| `user.roles.contains('staff')` | `@user.roles:"staff"` |

`now().plus(...)` and `now().minus(...)` take a duration, a number and one of `s`, `m`, `h`, `d` or `w`. `user`, from `@protobase/layout`, gives [what the session says of the reader](#conditions-on-the-reader): `user.id` and `user.organization_id` as values a field compares with, and `user.roles.contains(role)`. A filter's arrow gives one condition, or the layout fails as it loads; AIP-160 text stays for what the builder does not write, such as `related()`.

## Texts in the reader's language

A `<Trans i18nKey="..." />` shows one of the app's own texts in the reader's language, as react-i18next's `<Trans>` does, wherever text goes: as a child, or as a `title`, `description`, `label` or `empty`. Its message is ICU, `values` gives what it formats, from a record with `{{path}}` or `data.title`, and `components` the element each of its tags draws:

```tsx
<Card title={<Trans i18nKey="today.open" values={{ count: 2 }} />}>
  <Trans i18nKey="today.owner" values={{ name: '{{owner}}' }} components={{ b: <Text as="strong" /> }} />
</Card>
```

A key of a namespace is `invoices:send.title`, or `send.title` with `ns="invoices"`. The texts are the app's `locales/<lng>/<ns>.json`; see [Your own texts](/reference/languages/#your-own-texts).

## How a page reads its data

The build compiles each page into a read plan: one ordinary API read per data block, each known before any record is read, so all of them start together when the page opens and none waits for another's rows. There is no combined page query: each read is a request of its own. `/api/meta` sends each user the plan of the page as they see it, so it holds no read of a resource they cannot read and no field they cannot read.

- **One read per block.** `Stat`, `RecordCard`, `Table`, `CardRow`, `RecordRow`, `RecordCards`, `Thread`, `Chart`, `Timeline`, `RelatedList`, `LinkedRecords` and `LinkedRecord` each make one list, count or `:aggregate` read. A `Thread`'s tool calls, the row a `Table`'s or the bar a `Timeline`'s `select` chose, each `<resource>.count` a condition names and the total per record of a `Table` or `RecordCards` inside the records of another (`#total`) are reads of their own. A block under `Show` or `Match` is read anyway: the condition decides only what is drawn.
- **Fields are derived.** You never write `fields`. Each read asks for its key and every field drawn in its scope: by `Field`s, [field components](#field-values), `{{path}}`s, conditions and table columns, and the fields a nested list ties itself by. A block whose view decides what it draws, such as a `Table` without `columns` or a `RecordRow`, reads every field. So does a read whose records an `Action` or an edit form changes, since it asks for each record's ETag and an ETag covers the whole record. The other reads ask for no ETag (`etag=false`), so the database reads only their fields.
- **A nested read carries the read around it.** A block inside the records of another ties itself to them by a field: a `RelatedList`'s `target`, a `LinkedRecord`'s or `LinkedRecords`'s `source`, or `task_id = {{id}}` as a top-level `AND` term of a filter. Its read takes that as a [`related()`](/reference/api/#filtering-through-related-records) term holding the outer read's own filter, order and page size, such as `related(task_id, tasks.id, (status = "open"), "id desc", 10)`, never the values of records read first. A `LinkedRecords` ties itself by the JSON list of keys the same way, `related(id, tasks.waits, …)`. Terms nest for a list two levels deep.
- **Per record, in one read.** Inside a repeated record, such as a `CardRow` or a `RecordRepeater`, a list reads its `perPage` (or `limit`) for each record with [`limit_per`](/reference/api/#first-rows-per-value), and a `Stat` count is one `:aggregate` grouped by the field it ties itself by. Each nested read holds at most 500 records in all, the API's largest page, and the build warns when the records around it times its page are more, as some records would show fewer. A `LinkedRecords` there reads one page for all the records around it, of up to `perPage` records for each of them, since one record can sit in several lists. A `RecordRow` there needs a `limit`.
- **The page's own record.** A field of it that the address does not hold, `{{@root.project_id}}`, becomes `related()` on that record by its key, so the page's record is not read first. Page parameters and the page record's key stay `{{…}}` slots in the plan, which the address fills.
- **Indexes.** [`protobase doctor`](/reference/cli/#doctor) judges every planned read with the scan guard's rule, the outer reads its `related()` terms carry included, so it reports a nested read's missing index before the API refuses the read.

When a page opens, the web starts every read of its plan at once, with the page's parameters filled in, whatever a condition says and however deep a block sits. A `RecordCard`, `CardRow`, `Stat`, `RelatedList`, `LinkedRecords` and `LinkedRecord` then draw from their read and read nothing themselves; one inside the records of another takes the rows of its own record out of its read, by the field it ties itself by. Inside a record the plan did not read, such as one of a list's later pages, a `RelatedList`, `LinkedRecords` or counting `Stat` tied to that record reads once for all the records of that page: a `RelatedList` the first `perPage` records per record in one list with the page's keys in `in()` and `limit_per`, a `LinkedRecords` every key the page's records name, a `Stat` one `:aggregate` grouped by the field it ties itself by; each record takes its own rows or count out of it, never reading by itself. A `Table`, `Thread`, `Chart` and `RecordCards`, the row a `select` chose, a `Thread`'s tool calls and each `<resource>.count` a condition names start in the same wave with the very request their block makes, labels, photos and totals included, so the block finds it loading or loaded once it draws and nothing is read twice. A `Table`, `Thread` or `RecordCards` inside the records of another draws its first rows from its planned read in the same way, its own record's out of all: that read asks for the names of the records its relations point at and its cards' photos, as the block's own read would, and beside it a count gives each record its total, so a table says "The first 10 of 37." for each record. Only what comes after, such as a thread's earlier messages or a table sorted by one of its headers, the block reads itself. A `Show` or `Match` decides only what is drawn: switching what it shows starts no new read. A change to a resource, live or the page's own, reads again exactly the reads of that resource, and a nested read also when the records around it change.

Each read in the plan (`page.reads.reads`) names its block by a JSON Pointer into the page's tree, such as `/children/0/children/2`, which `elementAt(tree, pointer)` finds. It gives the read's `resource`, its `kind` (`list`, `count` or `aggregate`), `filter`, `orderBy`, `pageSize`, `limitPer`, `groupBy`, `fields` (absent for every field), `etag`, and for a read inside the records of another its `split`: the `field` its rows hold the value `source`, a path, reads where the block draws, and the `parent` read, by `planReadId(read)`. `compileReadPlan(tree, { models })` makes the same plan from a tree of your own. `runReadPlan(plan, read, { params })` starts every read at once through `read` and gives each outcome by `planReadId`, and `plannedRows(read, rows, scope)` the rows of one record around a block.

A [frame element](/reference/frames/)'s declared `reads` are planned: the page starts them with the others, each a part of its own, and the frame draws from them. A frame that declares none is listed outside the plan (`page.reads.outside`), and `protobase doctor` lists it.

<gap>A `RecordRow` of a view with `listOf` or `searchesOf` cannot start its read when the page opens because starting the user's saved records or searches ahead of it is not implemented, so it reads once it draws, under a `Show` or `Match` once its condition holds.</gap> <gap>A `RecordRow` inside the records of another block cannot start its read when the page opens because a planned first page per record is not implemented, so it reads once it draws.</gap> <gap>A `Chart` cannot sit inside a repeated record because grouping a chart per record is not implemented.</gap> <gap>A `Table` or `RecordCards` tied by a JSON list of keys cannot show every record all its rows and its total when the lists around it hold more than 500 keys or rows in all because paging such a read is not implemented.</gap>

## Field values

<gap>A [`LinkedRecord`](#related-records), a related record, cannot sit in a line of text.</gap>

The field components show one value of the record around them inside a line of text: in a `Text`, a `Link` or a `Summary`, beside words and links. They are [react-admin's field components](https://marmelab.com/react-admin/Fields.html), with the same names, props and defaults, so a layout reads as a react-admin page does. `source` is a [path](#paths-and-scopes), and a `source` no record around it has fails the build with the closest field, as any path does.

```tsx
<RecordCard resource="repairs" recordKey="42">
  <Details>
    <Summary><TextField source="bike" /> <ChipField source="state" /></Summary>
    <Text>Due <DateField source="due_at" format="relative" />, quoted at <NumberField source="quote" options={{ style: 'currency', currency: 'EUR' }} />.</Text>
    <Text>Paid: <BooleanField source="paid" />. Manual: <UrlField source="manual_url" content="Workshop manual" /></Text>
  </Details>
</RecordCard>
```

| Component | Shows | Props besides `source` and `emptyText` |
| --- | --- | --- |
| [`TextField`](https://marmelab.com/react-admin/TextField.html) | The value as text; an enum value as its label; with `format`, the name or sign its code stands for. | `format`, `locales` |
| [`NumberField`](https://marmelab.com/react-admin/NumberField.html) | A number, a numeric string read as one, formatted by `Intl.NumberFormat`. `format`, which react-admin does not have, writes it as a view's [field format](/reference/ui-config/#names-and-columns) does: `duration` or `seconds` for milliseconds, `bytes` or `decimal-bytes` for a count of bytes, so `<Text>Saving paused for <NumberField source="paused_ms" format="seconds" /></Text>` reads `Saving paused for 125.0 s` without changing the list's column. | `locales`, `options`, `format` |
| [`DateField`](https://marmelab.com/react-admin/DateField.html) | A date, by default without its time; a date-only value such as `2026-02-15` on its own day in every time zone. | `showDate` (default `true`), `showTime` (default `false`), `locales`, `options`, `format` |
| `DateRangeField` | A period, from the date of `source` to the date of `to`, each written as a `DateField` writes it. | `to`, `locales`, `options`, `sameYear`, `separator` (default ` – `) |
| [`BooleanField`](https://marmelab.com/react-admin/BooleanField.html) | A check mark for true and the word for false. | `valueLabelTrue`, `valueLabelFalse` |
| [`UrlField`](https://marmelab.com/react-admin/UrlField.html) | A link to the address the value holds, a web address in a new tab. | `content`, the link's text instead of the address; `sameTab`, a web address in this tab |
| [`ChipField`](https://marmelab.com/react-admin/ChipField.html) | The value as a badge, in the view's value colours. | |

`emptyText` is shown when the value is empty, and nothing is shown without it. `locales` is a locale or a list of them, such as `nl-NL`, and is the reader's language when omitted; `options` are the `Intl` options, such as `{ style: 'currency', currency: 'EUR' }` or `{ dateStyle: 'long' }`, and locales or options `Intl` does not take fail the build.

An `Intl` option may read the records around the field by a [path](#paths-and-scopes), such as the currency each record is in. When that value is empty, or one `Intl` does not take, the field is written without its `options`:

```tsx
<Text>Total <NumberField source="total" options={{ style: 'currency', currency: '{{currency}}' }} /></Text>
<Text><DateRangeField source="starts_on" to="ends_on" locales="en-US" options={{ dateStyle: 'long' }} sameYear={{ month: 'long', day: 'numeric' }} /></Text>
```

Where Protobase differs from react-admin:

- `DateField format="relative"`, which react-admin does not have, shows how long ago or ahead the moment is, such as "3 hours ago", as the lists show relative times, and `format="relative-short"` in narrow words, the same in every browser, "just now", "12 min ago", "3 h ago", "yesterday", "2 days ago", or "in 12 min" for a time to come, for a narrow line. Neither takes `showDate`, `showTime`, `locales` or `options`.
- `DateRangeField`, which react-admin does not have, shows a period of one day as that day, and one with a single date as that date. With `sameYear`, the first date of a period within one year is written in those options instead of `options`, in the time zone and calendar of `options` unless it names its own, as in "October 26 – October 30, 2026".
- `TextField format="country"` writes a country code (ISO 3166) as its name, such as `IE` as "Ireland", and `format="currencySign"` a currency code (ISO 4217) as its sign, such as `GBP` as "£". A code that stands for none is written as it is.
- A `DateField` with `showDate` and `showTime` both false, which react-admin refuses as it draws, fails the build.
- `UrlField` links only to an `http:`, `https:`, `mailto:` or `tel:` address or a path on the app's own origin; any other address, such as a `javascript:` one, shows as text. It cannot sit in a `Link`, as a link cannot hold a link.
- `TextField` and `ChipField` show an enum value by its label from the view, where react-admin shows the stored value.
- Props that take code in react-admin, such as `transform`, `render` or icons, are not taken: a layout holds data only.

<gap>A layout cannot show a related record's value inside a line of text with a `LinkedRecord` because drawing a `LinkedRecord` inline is not implemented; it stands on its own, as [related records](#related-records) show.</gap>

In the [text form](#text-form) each one reads as its formatted value, a `UrlField` as a Markdown link, and a `BooleanField` as Yes or No.

`Details` and `Summary` are HTML's [`<details>` and `<summary>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/details): a line that opens to show the rest and closes again, by the browser alone, with no script. A `Details` takes one `Summary`, as its first child, and `open` to start open; a `Summary` holds one line, as a `Text` does, and sits in a `Details` only. In the text form a `Details` reads as its summary, then the rest.

## Paths and scopes

A `RecordCard`, a `LinkedRecord`, each card of a `CardRow` and each entry of a [`RecordRepeater`](#related-records) put their record on a stack of records: an element inside both a task's `RecordCard` and a `CardRow` of its claims sits in a claim, inside the task. A bare name is looked up in the innermost record, then in each record further out, then in the page's own record; the [compatibility page](/features/compatibility/#template-paths) says which template syntax this follows:

| Path | Reads |
| --- | --- |
| `status` | The nearest record that has a field `status`, then each record around it in turn. |
| `meta.size` | `meta` as above, then `size` from that value only: when it has none, the path is empty, and no record further out is tried. |
| `../id`, `../../id` | The record one, or two, out from the nearest. |
| `this.id`, `./id` | The nearest record only. |
| `@index`, `@first`, `@last` | The card's place among a `CardRow`'s cards, or the entry's among a `RecordRepeater`'s, from 0, and whether it is the first or the last. |
| `@root.id` | The page's own record, in a [block tree on a record page](#record-pages). |
| `@params.window` | The [page parameter](#page-parameters) `window`, which a `SelectInput source="window"` on the page sets, or which the `Page` reads from its address with `params`. |
| `@form.from`, `@data.preview.number` | In a [dialog](/reference/dialogs/), its input `from`, and the answer of its function read `preview`. |
| `@now.date`, `@now.time`, `@now.datetime`, `@now.iso`, `@now.short` | The moment the slot is filled, as the reader's clock reads it in their time zone: `2026-12-20`, `14:30`, `2026-12-20 14:30`, `2026-12-20T14:30:05+01:00`, and in words `20 Dec, 14:30`, the month in its three English letters in any language. |
| `@local.datetime.taken_at` | A date or timestamp field of a record around it, as `@now` writes a moment, but `iso`, which the field already is: `date`, `time`, `datetime` or `short` of a timestamp, `date` alone of a date, which has no time of day. |

`Field source`, a field component's `source`, `Diff source`, `Stat field`, `Progress`, and the names in a [condition](#conditions) take a path. A string prop takes `{{path}}` placeholders in double braces, filled with the path's value where the element draws, and empty when it has none:

- `title`, `description`, `empty`, `label`, and a field component's `emptyText`, `content`, `valueLabelTrue` and `valueLabelFalse` read any path: `<Table resource="claim_steps" title="Steps of {{title}}" />`.
- `filter`, `recordKey` and `values` read a field of a record around them. A filter takes one only as a top-level `AND` equality, `claim_id = {{id}} AND done = false`, the shape a read can take for every row at once with a [`related()`](/reference/api/#filtering-through-related-records) filter. A filter takes a page parameter anywhere.
- `when` takes them where a name cannot go, such as `this.status = '{{../status}}'`, since a name in AIP-160 cannot start with `../` or `@`.
- A [link's address](#addresses) takes them in its resource, key, tab, filter, order and values.
- `@now` and `@local` go where the browser fills the slot, such as an input's `defaultValue`, `Snapshot {{@now.date}} {{@now.time}}`, a link's values and a page form's body. The build refuses them in a read's filter, which the server plans, and in a flow's calls and go step, which may also run over MCP, which knows no reader's time zone: give a dialog's input the moment as its `defaultValue` and send `{{@form.<input>}}`. A `@local` path on a field that is no date or timestamp fails too. A page's [text form](#text-form), which the server writes, fills them in the server's time zone.

A placeholder quoted on its own in a filter or condition, `title = '{{title}}'`, is filled with its quotes and backslashes escaped, so any text stays one value: a placeholder is escaped for the string it lands in, not for HTML. One inside a longer quoted value, `title = 'about {{title}}'`, fails the build, as it would be filled unescaped. Paths are all a placeholder holds: no helpers, subexpressions, literals, `@key` or `{{{triple braces}}}`. A `{{…}}` that holds anything else fails as soon as the layout loads, before its names are checked.

The build checks every path where it sits:

- **Typos.** A name no record around it has fails, naming every record searched and the closest field: `"claimd_at" is no field of task_claims, tasks; did you mean claimed_at?`. A name the build accepts that has no value in a record draws empty.
- **Bad roots.** `../` past the outermost record, `@root` on a page without a record, `@index` outside a `CardRow` or `RecordRepeater`, and `@params.x` without a `SelectInput source="x"` on the page fail.
- **Reads that would wait.** A per-row value in a filter in any other place than a top-level `AND` equality (with `>=`, inside `OR` or `NOT`, a second one), `@index`, `@first`, `@last` or `this` in a filter, key or values, and any placeholder in `resource`, `sort`, `columns` or `limit` fail with "this would wait for the parent's rows": each block's records are one read of their own, and none may wait for another's rows.
- **Shadowing.** A bare name that more than one record around it has reads the nearest, and the build warns which it read and how to write the others: `"id" resolves to task_claims; write ../id for the one of tasks`. `protobase build --strict` fails on it instead. `this.`, `./`, `../` and `@` paths never warn.

## Record pages

A block tree on a record page sets no page parameters, chosen rows or tabs of its own.

A record page holds a tree of blocks among its items with `l.blocks(tree)`, in a [tab](/reference/ui-config/#tabs) or in the main column, beside its sections and related tables. The tree is written in JSX like a composed page's, and checked and read like one, inside the page's own record: `@root` is the record, and it is the last record a bare name reaches, so `{{title}}` and `{{@root.title}}` both read the record's title where no record nearer has one. The page keeps its address, `/<resource>/<key>`, its breadcrumbs, its place among the recent records and its actions.

```tsx
/** @jsxImportSource @protobase/layout */
import { Thread } from '@protobase/layout'
import { l, view } from '@protobase/schema'

export const tasksView = view<typeof tasks>('tasks').layout((r) => [
  l.tab('Task', [l.section('Task', [r.title, r.status])]),
  l.tab('Log', [l.blocks(<Thread title="Log of {{@root.title}}" resource="task_notes" filter="task_id = {{@root.id}}" time="noted_at" text="body" />)]),
])
```

The view's file is then `.tsx` and starts with the JSX import source, as a [layout file](#setup) does, or it imports the tree from a layout file of its own. [`recordLayout('tasks', ({ data }) => ...)`](#typed-layouts) writes the same tree typed by the record, `data.title` for `{{title}}`.

| | |
| --- | --- |
| `tree` | One element: any block or frame element but a `<Page>`. |
| `when` | `'editing'` or `'reading'` to show it only on the form or only on the read view, as other items take. |

Every block reads as it does on a composed page, all its reads started at once as the record page opens. The record's key comes from the address, so a filter that takes `{{@root.id}}` reads at once. A filter that takes another field of the record, such as `id = {{@root.owner_id}}`, reads with a [`related()`](/reference/api/#filtering-through-related-records) filter on the record by its key, so it does not wait for the record either. Blocks that work on a record, such as a `Field` or an `Action`, work on the page's record where no record nearer is around them.

The server checks each tree against the resources when it starts, as it checks pages: a name the record does not have fails, naming the record's resource, `"titel" is no field of tasks (@root); did you mean title?`, and a name a nearer record shadows warns as [above](#paths-and-scopes). A `<Page>`, a `SelectInput` or a block that chooses a row with `select` in the tree fails too, since the record page's address is the record's; `Tabs` keep their tab in a parameter of it they name, `<Tabs param="view">` (see [Tabs and Tab](/reference/blocks/#tabs-and-tab)). <gap>A block tree on a record page cannot hold a `SelectInput` or a `select` because page parameters and chosen rows in a record page's address are not implemented.</gap> Each reader gets the tree without what they cannot read, and no tree when nothing of it is left.

A record's [focus page](/reference/ui-config/#focus-pages) can be a tree as well: `.record({ focus: true, tree })` takes one rooted in a `FocusPage`, checked, pruned and read as these are, with its panels opened by the record's `?panel=` address. See [Focus pages](/reference/blocks/#focus-pages).

## Page parameters

A page parameter holds one value, from a fixed list of choices.

A page holds a choice in its own address: `SelectInput` draws a select whose choices each link to the page with that choice in the query, `/claims?window=30d`, and the layout reads the choice as `@params.window`. Reloading or sharing the address keeps it, and the browser's Back goes to the choice before. It takes the props of [react-admin's `SelectInput`](https://marmelab.com/react-admin/SelectInput.html): `source` names the parameter, `choices` lists `{ id, name }` objects, `label` is shown beside it, and `defaultValue` holds while the address names none of the choices. It writes into the page's address, not into a form. With `local`, it holds its choice for the page alone instead: choosing changes what the page shows, its `@params.<source>`, without the address, which stays the page's own, so a reload starts from `defaultValue` again, such as which of a person's apps a plans page shows.

```tsx
<Page title="Claims">
  <SelectInput source="window" label="Window" defaultValue="7d" choices={[{ id: '7d', name: 'Last 7 days' }, { id: '30d', name: 'Last 30 days' }]} />
  <Table resource="task_claims" title="Claims of the last {{@params.window}}" filter="claimed_at >= now() - {{@params.window}}" select="claim">
    <Field source="status" />
    <LinkedRecord source="worker_id" reference="workers" />
  </Table>
</Page>
```

A value in the address that is none of the choices reads as `defaultValue`, and as empty without one. A filter that reads `@params` is checked once for each choice, and for the empty value when there is no `defaultValue`, so a choice that makes the filter invalid fails the build: `filter with window = "soon": …`. A `SelectInput` without `choices` shows the value its address gives as text; a `filter`, `recordKey` or `values` cannot read it, which fails the build, as any text in the address would reach the read.

A `Table` with `select` chooses one of its rows: each row links to the page with its key in the parameter `select` names, `?claim=11`, the chosen row looks selected and is marked `aria-current`, and the table's children draw under it inside that row's record, as inside a `RecordCard`. While no row is chosen they draw nothing, and Back clears the choice. A table with `select` shows its rows as a table, never in another display. Each parameter name is used once on a page, by one `SelectInput` or one `select`. A name is letters, digits and `_`, other than `__proto__`, and each choice's `id` is one the address can hold, never empty. A form under the chosen row asks before another row, or Back, replaces it, as before leaving the page.

In the [text form](#text-form), a `SelectInput` reads as its label and its choice's name, `**Window**: Last 30 days`, from the `params` you pass, and a `select` table's children as the row `records` gives for it.

A [`Timeline`](/reference/blocks/#timeline) takes `select` too: a bar links to the page with its `bar` value in the parameter, and its children draw inside the chosen bar's first record.

<gap>A data block other than a `Table` or a `Timeline`, or a list display such as a map, cannot take `select` because choosing a row there is not implemented.</gap>

### Reading the address without drawing it

`<Page params={['app', 'login']}>` reads those query parameters of the page's address without drawing them, for a page others link to with what it is about, such as `/add-user?app=7&login=<token>`: each is `@params.<name>` in its slots, its function reads' queries, its forms' bodies, its links and its [conditions](#conditions), holding what the address gives, as it gives it, and empty without one. Nothing draws it, so a sign-in token in the address stays off the screen and out of the [text form](#text-form). It keeps the value the page opened with once an [address notice](/reference/blocks/#address-notices) or a link takes it out of the address, until the address gives it another.

```tsx
<Page title="Add a user" params={['app']}>
  <FunctionData name="app" function="app-of" query={{ app: '{{@params.app}}' }}>
    <Text>Adding a user to {'{{name}}'}</Text>
  </FunctionData>
  <Show when="@params.app != ''"><Text>An app is chosen.</Text></Show>
</Page>
```

Each is a name, once, and none a `SelectInput` or `select` on the page also sets, which would draw it; the server stops at startup otherwise. A flow writes one back with a go step to the page's own address and `replace: true`, which changes it in place; see [Flows](/reference/dialogs/#flows).

## Conditions

`<Show when="...">` keeps its children while the condition holds, and draws its `fallback` while it does not; `<Switch>` draws the first of its `<Match when="...">` that holds, or its `fallback`, as [SolidJS's](https://docs.solidjs.com/reference/components/show) `Show`, `Switch` and `Match` do. A condition is AIP-160 over named values:

| Name | Value |
| --- | --- |
| `status`, `plan.name` | A field of the records around it, through relations, by the [lookup of paths](#paths-and-scopes). |
| `invoices.count` | How many `invoices` the user can see (an exact count from the list API). |
| `@user.id`, `@user.roles`, `@user.organization_id` | What the session says of the person reading: see [conditions on the reader](#conditions-on-the-reader). |
| `@session.guest` | A fact the app works out from the reader's session, such as whether they are a guest: see [session facts](/reference/shell/#session-facts). |
| `@form.os_type`, `@data.preview.total` | In a [dialog](/reference/dialogs/) or a [create form](/reference/ui-config/#create-forms-as-trees): what an input or a field of the form holds, and what a function read, a file or a connection answered, as the form changes. |

A boolean field named alone, `is_favorite`, holds while it is true, and `NOT is_favorite` while it is not; the config refuses as it loads any other field named alone, and a text or number standing alone. Comparisons, `AND`, `OR`, `NOT`, parentheses, `isNull(field)`, `in(field, "a", "b")`, `now()` and `now() + 7d` or `now() - 1h` work; a time compares with a timestamp field as the list API compares it. Any other function, such as `regex()` or `related()`, works only in a list's `filter`, which the API reads, and a condition that calls one fails as the config loads. A field that is missing or that the user cannot read makes the comparison false, and a `Show` that names a resource or field the user cannot see is left out of their page.

In a [typed layout](#typed-layouts), `when` takes [the builder's](#the-condition-builder) condition too: `when={data.status.eq('done')}` or `when={resources.invoices.count.gt(0)}`.

Record pages take the same conditions in the `when` of `l.section`, `l.related` and `l.sidebar`; see [Form and read view](/reference/ui-config/#form-and-read-view).

### Conditions on the reader

`@user.id`, `@user.roles` and `@user.organization_id` name what the session says of the person reading: their key, their roles and the organization they work in. `@user.roles:"staff"` asks whether their roles hold one, and a field compares with their key or organization, `assignee_id = @user.id`, on a record's own fields:

```tsx
<Show when='@user.roles:"staff"'>
  <Action name="reassign" />
</Show>
<RecordRepeater>
  <Show when="assignee_id = @user.id" fallback="Assigned to someone else">
    <Text>Yours</Text>
  </Show>
</RecordRepeater>
```

- The server fills them in from the session and gives them to the page in [`/meta`](/reference/api/#meta-and-openapi-per-caller), never from the page itself, so each reader's `/meta` is their own.
- A `Show` whose condition reads only `@user` and `@session` and fails for the reader is left out of their `/meta`, with what it holds, or keeps only its `fallback`, so a staff-only part never reaches anyone else's browser. A `Switch` decides such a `Match` the same way: one that fails for the reader goes, and none after one that holds is sent.
- A visitor has no `@user.id`, and a comparison with it holds for nobody, `!=` too; their roles are those of the `anonymous` role. A name the session does not give, such as `@user.email`, and `@user.roles` on the right of a comparison or among `in()`'s values, fail as the config loads.
- `@session.<name>` reads a [session fact](/reference/shell/#session-facts) the app or a plugin declares, such as `@session.guest = true`, and is decided per reader as `@user` is. A fact nobody declares stops startup.
- A list's `filter` takes the same names, which the API fills in: see [filtering by the person reading](/reference/api/#filtering-by-the-person-reading).
- A condition only chooses what is drawn. What the reader may read and change is still what the [access rules](/reference/access/) allow.

## Named trees

A piece of your own made of blocks, such as a badge you place on cards, record pages and related rows, is a **named tree**: declared once with `tree(name, options, body)`, exported, and used through a plain import like a block.

```tsx
// config/tickets/due-badge.tsx
/** @jsxImportSource @protobase/layout */
import { ChipField, DateField, Show, Switch, Match, Text, tree } from '@protobase/layout'

export const DueBadge = tree('DueBadge', { needs: 'record', fields: ['due_at', 'status'], props: { soonDays: 'number' } }, () => (
  <Show when="due_at != null AND status != 'done'">
    <Switch fallback={<Text>Due <DateField source="due_at" format="relative" /></Text>}>
      <Match when="due_at < now()"><ChipField source="status" /></Match>
      <Match when="due_at < now() + {{@props.soonDays}}d"><Text>Due soon</Text></Match>
    </Switch>
  </Show>
))

// anywhere a ticket is around it
<DueBadge soonDays={3} />
```

- `needs` is the context it must sit in: `record` (inside a record, or on a record page), `list` (inside a `RelatedList`'s, `LinkedRecords`'s or `FieldItems`'s list), `form` (in a [dialog](/reference/dialogs/) or a [create form](/reference/ui-config/#create-forms-as-trees)) or `page`, anywhere, the default.
- `fields` are fields the record around it must have.
- `props` are what a use takes, each `text`, `number`, `boolean`, `field` (a field of the record around it), `condition` or `elements`, with `?` when a use may leave it out. `children: 'elements'` takes the elements written inside a use. TypeScript types a use's props from them.
- The body is built once, as the config loads, and reads the props as `{{@props.<name>}}`: a whole prop or child takes the value as it is, elements too, and text inside a longer text or a condition takes its text, escaped where it is quoted. In a condition, `@props.<name>` is also a name, which takes the value as a literal: `status = @props.status`. A missing optional prop is left out where it is a whole prop or child, and empty, or `null` as a name, elsewhere. Everything else in the body reads the context it is placed in, as built-in blocks do: `{{title}}` and `Field source="title"` read the record around the use.

A use is stored as `{ type: 'Component', props: { name, props } }`. As the server starts, it gathers every named tree the config reaches, those used inside other named trees and plugins' included, and replaces each use with the tree's body before anything is checked, planned or pruned. So the reads of the body join the page's [read plan](#how-a-page-reads-its-data), what a caller may not see is left out of their page as for any block, and a client only ever draws built-in blocks. Each block a use expands to keeps the tree's name as `from: 'DueBadge'`, and errors name the tree and where it is used: `Page "home": <Page> › <DueBadge>: DueBadge needs a record around it`. Startup stops on a use that does not fit where it sits (a missing context, a field the record lacks, a prop it does not declare, a missing one or a value of another kind), on a tree that uses itself, and on two named trees of one name, naming the files that declare them. Trees are found only through the config that uses them, never by their folder. <gap>A named tree cannot be used in an email template because the templates do not expand named trees.</gap>

## Named actions

`<Action name="..." />` is a button for an action of the resource's view (the record's resource, or `resource="..."` outside a record). The view declares what it does:

| Builder | Does |
| --- | --- |
| `a.update(name, { label, set, confirm?, icon?, bulk?, inputs? })` | Updates the record with `set`, with its ETag; not offered on a record that holds those values already, unless it asks for `inputs`, whose answers it writes where `set` says `'{{name}}'`; `'{{@now}}'` writes the moment the server runs it. |
| `a.create(name, { label, resource, values, confirm?, icon?, bulk?, inputs? })` | Creates a record of `resource` as the user, on the server, with `values`, `{{field}}` replaced by the record's values and `{{@form.<input>}}` by its inputs' answers; see [actions that create a record](/reference/ui-config/#actions-that-create-a-record). |
| `a.remove(name, { label, confirm?, icon? })` | Deletes the record (soft delete when the resource has one). |
| `a.link(name, { label, to, icon?, reload? })` | Goes `to` an [address](#addresses) in the app, with `{{field}}` in its key, tab, filter, order or create values replaced by the record's value (one in quotes in a filter, `title = "{{title}}"`, with its quotes escaped, so any text stays one value), and its resource too when that is only `{{field}}`: see [links to a resource the record names](#links-to-a-resource-the-record-names). With `reload: true` the browser loads it in full, such as **Add user**'s page, which reads its address only as it loads. |
| `a.link(name, { label, href, icon? })` | Opens an `href` that leaves the app (`https:`, `mailto:`), with `{{field}}` replaced by the record's value (percent-encoded); an `https:` or `http:` link opens in a new tab without the referrer. An `href` that is only a field, `'{{website}}'`, opens the URL the record holds, as it is: see [links to a record's URL](#links-to-a-records-url). A path in the app is refused when the config loads: give it as `to`. |
| `a.ai(name, { label, prompt, writes, confirm?, icon? })` | Has the model write the field `writes` of the record from `prompt`, `{{field}}` replaced by the record's values, as the user, on the server; see [AI fields and actions](/reference/ai/#ai-actions). |
| `a.flow(name, { label, steps, icon?, mailbox? })` | Opens [dialog layouts](/reference/dialogs/) and calls API functions in turn, with no code; see [Flows](/reference/dialogs/#flows). |

`icon` is one of `archive`, `arrow-right-left`, `ban`, `bath`, `bed`, `bell`, `bookmark`, `calendar`, `camera`, `circle-help`, `copy`, `cpu`, `door-open`, `download`, `external-link`, `file-text`, `hard-drive`, `heart`, `history`, `house`, `key`, `land-plot`, `leaf`, `memory`, `network`, `play`, `plug`, `plus`, `power`, `restart`, `ruler`, `send`, `server`, `stop`, `table`, `tag`, `terminal`, `upload`, `wallet` or `wrench`; another name shows a lightning bolt. With `confirm` the button asks first, and with `confirmWhen`, a condition over the record such as `starts_go`, only on a record where it holds, such as the approval that decides what it belongs to. Every builder also takes `when`, `otherwise` and `reason`, which limit the action to the records it [applies to](/reference/ui-config/#where-an-action-applies), and `variant: 'danger'`, which draws it in red. The button is disabled, with the reason as its tooltip, when the user may not update or delete the record (or, for an AI action, the field it writes), or when an update, delete or AI action has no record. After an action, everything shown of that resource reloads, and so do the lists its record page shows: what its `l.blocks` trees read, such as a `RelatedList` of the records the action wrote, and its `l.related` tables. The record page's action rail runs the same actions the same way; there an `a.link` is a real link that looks like the rail's buttons, which the browser can preview, copy or open in a new tab, while a disabled one is a disabled button with its reason. An `<Action>` block draws an `a.link` the same way: a real link that looks like its button, or its menu item in a `Menu`, and a disabled button with its reason where the action is disabled.

### Actions in a list

It runs only on the records the list has loaded, up to its `perPage` and any pages read with `pagination="more"`, and its dialog shows no progress, as for [signing several records off](/reference/blocks/#signing-several-records-off).

Where an `Action` sits decides what it runs on. Directly in a `RelatedList` or `LinkedRecords`, outside its `RecordRepeater`, it runs on every loaded record of that list; inside the `RecordRepeater`, it runs on the one record of its entry:

```tsx
<RelatedList reference="approvals" target="release_id">
  <Action name="approve" />
  <RecordRepeater>
    <Card title="{{title}}"><Action name="approve" /></Card>
  </RecordRepeater>
</RelatedList>
```

The list's button counts the records the action applies to, such as **Approve (3)**, and runs as a [selection in a list](/reference/blocks/#signing-several-records-off) does, whether or not the action has `bulk`: it asks its question or inputs once, a checklist shows each box once however many records hold it, and a record the person may not change is refused and named while the others run. With `count={false}` it reads as its label alone, and `title` names its dialog from the record the list sits on, such as `title="{{text}}"`. It is not offered when the list holds no record the action applies to, but an action with `otherwise: 'disable'` stays, disabled with its `reason`, while the list holds a record its `when` leaves out; an `a.link` is not offered there, but one inside the `RecordRepeater` links from each record, such as to ask again on one the action cannot run on. An `Action` with `resource` naming another resource keeps working as outside the list. In the [text form](#text-form), the list's action reads as its label alone, `Approve`. <gap>The text form cannot count the records a list's action applies to because the layout package has no resolver for whether an action applies to a record.</gap>

<gap>An `Action` in a list cannot run on records past the pages the list has loaded because reading the rest of a list for an action is not implemented.</gap>

### Disabled on the block

A view's `when` decides where an action applies anywhere it shows. An `<Action>` block can hold its own button back on top of that, with `disable`: a list of conditions over the record it runs on, each with the `reason` it gives, its `{{field}}` slots filled from that record, and the `offer` of another action of the view to do instead. Where one holds, the button is drawn disabled with its reasons as its tooltip, but pressing it opens a dialog that says why, beside the button of each offered action on its record, such as a link to ask again. The text form reads it as **Approve (disabled: …)**.

In a list, a record one holds on is not ready: the button runs on the ready ones, and is held back the same way while none is. With `all`, it runs only once every record is ready, a record the view leaves out or the person may not change included; until then it is held back with each record's reason. The check is made as the button is pressed: the records still run one after another, so a failure on one leaves the others done.

`intro` puts its own line under the dialog's title instead of the action's `confirm`, or none with `false`, and `inputs` words the action's inputs by name: a `label`, a `help` line, and for a checklist the `empty` note shown when the records hold nothing to tick. Both fill their `{{…}}` from the record around the block, as `title` does.

```tsx
<RecordCard resource="todos" recordKey="1">
  <LinkedRecords source="waits" reference="waits">
    <Action
      name="approve"
      count={false}
      all
      title="{{text}}"
      intro="Tick each detail you confirm. Only what you tick is covered."
      inputs={{ checked: { label: 'What you checked', empty: 'This wait came before checklists, so there is nothing to tick.' } }}
      disable={[
        { when: 'NOT isNull(unclear)', reason: 'This ask is too vague to sign: {{unclear}}', offer: 'clearer' },
        { when: 'NOT listed', reason: 'Its checklist is not written yet.' },
      ]}
    />
  </LinkedRecords>
</RecordCard>
```

The server refuses at startup a condition or a reason slot that names what the record does not have, an `offer` its view does not declare, wording for an input the action does not have, and `all` on a button that does not run on a list. <gap>A `disable` condition cannot be written with the [condition builder](#the-condition-builder) because typing it by the action's resource is not implemented.</gap>

### A page's own actions

A composed page declares actions of its own, for what no resource of the app holds, such as the devices a platform's function lists: `page(name, tree, { actions: (a) => [...] })`, with `a.link` and `a.flow`, as the [shell](/reference/shell/#actions) does. An `<Action name>` with no record around it and no `resource` places one, on the page or in a row of a [function read](/reference/dialogs/#outside-a-dialog)'s answer, such as the `RecordRepeater` of a `FieldItems` over a list it answers. All the rows come from that one read; pressing a row's button runs its flow on that row alone.

```tsx
export const network = page(
  'network',
  <Page title="Network">
    <FunctionData name="network" function="network-devices">
      <FieldItems source="devices">
        <RecordRepeater>
          <TextField source="name" /> <Action name="rename" /> <Action name="approve" />
        </RecordRepeater>
      </FieldItems>
    </FunctionData>
    <Action name="new_key" />
  </Page>,
  {
    actions: (a) => [
      a.flow('rename', { label: 'Rename', steps: [{ dialog: 'rename_device' }, { call: 'rename-device', body: { id: '{{id}}', name: '{{@form.name}}' } }] }),
      a.flow('approve', { label: 'Approve', when: "status = 'pending'", steps: [{ call: 'approve-device', body: { id: '{{id}}' } }] }),
      a.flow('new_key', { label: 'New auth key', steps: [{ call: 'create-key', name: 'created' }, { dialog: 'key_created' }] }),
    ],
  },
)
```

- **In a row**, `{{id}}` and the other keys of its slots, and the names of its `when`, read that row, which no model describes, so they go unchecked; its `when` is decided in the browser for each row, and a row it fails for shows no button. One that reads a row stops startup where it sits in none.
- **Its dialogs** open on no record. One may show what the flow's calls before it answered, `{{@data.<name>.<key>}}`, such as a key made once, when every flow that opens it names that call.
- **It asks nothing first**: no `inputs` or `confirm`; ask in a dialog step. As for the shell's, `/api/meta` decides a `when` on the reader, leaves out an action whose calls the caller may not make and the `<Action>`s that place it, and the server refuses at startup a function, dialog or page it does not have.
- **It runs on no record**: placed inside a record, it stops startup; name `resource` for the record's own action.

After the flow, the page reads everything it shows again, the function read's rows included.

A record page's [block tree](#record-pages) has actions of its own the same way, `l.blocks(tree, { actions: (a) => [...] })`, for what belongs in one place of the page and not on the record's rail, such as "Cancel plan" beside the plan it cancels, or a Remove on each row of a function read's answer. Its `<Action name>`s place them on the record or on a row; their slots and `when` read the row, then the record, and `@root.<field>` the record alone, such as `body: { app: '{{@root.id}}', name: '{{name}}' }`. They are checked, served and pruned as a page's own are, and the rail shows the view's actions alone.

```ts
view<typeof apps>('apps').layout(() => [
  l.blocks(environment, {
    actions: (a) => [a.flow('remove_variable', { label: 'Remove', steps: [{ call: 'remove-variable', body: { app: '{{@root.id}}', name: '{{name}}' } }] })],
  }),
])
```

A page's or a block tree's own action placed in a row opens its dialogs on that row: their title, description, texts and inputs' `defaultValue`s read its keys, such as `title: 'Remove {{name}}?'` or a rename that starts from `defaultValue: '{{name}}'`, unchecked as the action's own slots are, as no model describes the row. A block tree's action placed on the record page's record, off any row, opens its dialogs on that record the same way, such as `title: 'Delete {{name}}?'`. A shell action's dialog sits in no row, so the server stops at startup on one that reads one.

### Links to a record's URL

A link whose `href` is a single `{{field}}` opens the address that field holds, such as the page a listing came from:

```ts
a.link('source', { label: 'View on {{host}}', icon: 'external-link', href: '{{source_url}}' })
```

The value is used as it is, not percent-encoded, and must be an absolute `https:` or `http:` URL: on a record whose field is empty or holds anything else the button does not show. It opens in a new tab that gets neither the app's window nor its address. `{{host}}` in the label becomes the URL's host without `www.`, so the button above reads "View on example.com". The field must be one of the resource's, and the button shows to whoever the view grants the field, a visitor who is not signed in included; for anyone it hides the field from, the action is left out.

### Links to a resource the record names

A link whose address has only a `{{field}}` as its `resource` goes to the resource that field names, such as a record that describes a table and links to that table's list:

```ts
a.link('open_table', { label: 'Open table', to: { kind: 'list', resource: '{{name}}' } })
```

The button shows only while the app gives the user a resource of that name: on a record whose field is empty, or names a resource the user cannot see or the app does not serve yet, it is left out, and it shows once `/meta` names it. As the resource is known only when the link is followed, such an address takes no filter, order or create values, which the server refuses when it starts; a record's `key` may still be a `{{field}}`.

### Links to a record's document

`a.open('pdf', { label: 'Invoice PDF', document: 'pdf' })` is a link to the record's [document](/reference/documents/#opening-a-document-from-a-view), such as an invoice's PDF, which the app opens in its viewer for the file's type.

## Tailwind classes

Only the web draws the classes: a client that draws natively draws each element without them. <gap>A page built while the app runs, such as a bot's card or an assistant's page, cannot take classes.</gap>

Some pages are too custom for the blocks, such as a welcome page in the app's own style. For those, every built-in element takes `className`, Tailwind classes of the shell's stylesheet, and the plain elements [`Box`, `Row`, `Column` and `Text`](/reference/blocks/#box-row-column-and-text) build the page from the ground up, with [`Link`](/reference/blocks/#link) and a fixed [`Image`](/reference/blocks/#image) for links and pictures. Blocks stay the better choice where one fits: they bring data, access and every client along.

```tsx
<Page title="Welcome">
  <Column className="gap-6 rounded-xl bg-primary/10 p-8">
    <Text as="h2" className="text-2xl font-semibold tracking-tight">
      Good to see you, <Text as="span" className="text-primary-text">team</Text>
    </Text>
    <Row className="flex-wrap items-center gap-3">
      <Image src="/logo.svg" alt="" className="size-10" />
      <Text className="text-muted-foreground">Start with the orders that wait for you.</Text>
      <Link to={{ kind: 'list', resource: 'orders' }} variant="primary">Open orders</Link>
    </Row>
  </Column>
  <Table resource="orders" className="shadow-sm" />
</Page>
```

- **Where the CSS comes from.** The classes are those of the shell's own stylesheet, the classes Protobase's own screens use, such as `bg-primary`, `text-muted-foreground`, `gap-3` and `md:grid-cols-2`: an app ships no CSS. The server stops at startup on any other class in a tree of the app or its server plugins, naming the class, the tree and the element; `packages/layout/src/shell-classes.json` lists them. Theme tokens such as `bg-primary` and `text-muted-foreground` follow the app's [theme](/reference/theme/).
- **On a plain element** the classes are its whole look: a `Row` is only `flex`, a `Column` only `flex flex-col`, and a `Box` and a `Text` nothing. A `Link` or a fixed `Image` with classes drops its own look for them; a `Link` with a `variant` looks like a button of the app, hover and focus included, and its classes add to that.
- **On a block** they go on its outer element, such as a `Card`'s box, and add to its look. An `Action` puts them on its button, and a `Show` on a `div` around its children while it shows them; an [account block](/reference/blocks/#account-blocks), which draws no element of its own, gets a `div` around it that carries them. <gap>A class cannot change what a block's own look already sets, such as its padding, because ordering layout classes after the framework's own is not implemented.</gap>
- **In `/api/meta`** each `className` arrives as written, a prop like any other. A client that cannot use Tailwind classes draws the element without them, so a page reads everywhere when its words are in `Text` and its data in blocks.

## Addresses

Every place in the app has an address, and the app writes and reads them in one way, so no link or component spells out a path:

| Address | Is |
| --- | --- |
| `{ kind: 'list', resource, filter?, orderBy?, display? }` | A resource's list, with the filter, order and [display](/reference/ui-config/#list-displays) the list page would show. |
| `{ kind: 'record', resource, key, edit?, open?, tab?, standard?, version?, run?, panel?, file? }` | One record; `key` is its value, or its parts for a composite key. `edit: true` is its form (`?edit=true`), on a view whose record page opens as a [read view or locked](/reference/ui-config/#read-view-and-edit). `open` lists the titles of the record page's collapsed [groups](/reference/ui-config/#groups) that are open (`?open=<title>`, once per group), and `tab` the title of the [tab](/reference/ui-config/#tabs) it shows (`?tab=<title>`). `standard: true` is its standard page (`?standard=true`), on a view whose record page is a [focus page](/reference/blocks/#focus-pages) or [opens another](/reference/ui-config/#a-record-page-that-opens-another). On a workflow, `version` is the saved version its graph shows, read-only (`?version=<number>`), and `run` the run shown on it (`?run=<id>`); see [The workflow's page](/reference/workflows/#the-workflows-page). `panel` is the panel a [focus page](/reference/ui-config/#focus-pages) opens with, by a name its surface knows (`?panel=<name>`). `file` names a file field whose file opens in the [viewer](/reference/files/#viewers) for its type (`?file=<field>`). |
| `{ kind: 'create', resource, values? }` | The form for a new record, with `values` filled in by field name, as text: `{ kind: 'create', resource: 'notes', values: { listing_id: '{{id}}' } }` on a listing's page starts a note about that listing. A relation shows the name of the record it points at. The values are a start the person can change, not a rule: what they may write is still up to the access rules. A view with a [create page](/reference/ui-config/#create-pages) shows that page here instead, with the values in the address. |
| `{ kind: 'page', page, tab?, params? }` | A composed page; `tab` the name of one of its [tabs](/reference/blocks/#tabs-and-tab) (`/<page>/<tab>`), the first when omitted, and `params` its [page parameters](#page-parameters) by name (`?window=30d`). The [account page](/reference/auth/#account-page), `page: 'account'`, which every app has, is at `/-/account/<tab>`. |
| `{ kind: 'form', form?, about? }` | The page of a [form](/reference/forms/) people fill in, `/-/forms/<form>`, or without `form` the page that lists the forms to fill in. `about`, such as `{ resource: 'jobs', key: '{{id}}' }`, is the record it is [filled in about](/reference/forms/#forms-about-a-record). |
| `{ kind: 'home' }` | The app's root, `/`, which opens the first page the reader may see, as their roles give it: a member's overview and staff's dashboard, say. For a link that suits everyone, such as a Cancel or "Go to the console"; `href="/"` stops startup, as every path of the app does. |

The resources, pages and fields an address names are checked when the server starts, like every other name.

## Access

Every block reads the regular API with the user's token, so the access rules apply to each request exactly as on the list and record pages: row filters such as `.own` narrow every count, table and card, and hidden fields never arrive.

`/api/meta` also gives each user the page without what they cannot use, the way views lose hidden fields:

- a page whose `roles` leave the user out is not sent;
- an element whose resource they cannot see, or whose filter or sort names a field they cannot read, is left out with everything inside it, and so is a `Tab` left with nothing in it;
- `Field`, `Diff`, `Progress` and `Stat field` on a field they cannot read are left out, and table columns are narrowed;
- `ModalForm` needs create or update permission and keeps only the fields they may write;
- an `Action` missing from their view of the resource is left out, and so is a `Show` that names something they cannot see.
- an `Image` whose function they may not call is left out; a fixed one (`src`) is kept.
- a `Call` whose function they may not call is left out.

A frame element is left out, as any block, when the user cannot make one of its reads or read a field it names. Its fallback loses what the user cannot use like the rest of the tree, and a fallback left with nothing is sent as `[]`, so a client still draws nothing in its place.

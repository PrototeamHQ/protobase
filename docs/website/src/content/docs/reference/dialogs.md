---
title: Dialogs and flows
description: Server-driven dialogs from JSX layouts, and flow actions that open them and call API functions, with no UI code.
---

A flow runs on one record's button, never on a list's selection, and its inputs are a line of text, an email address, a number, a date, a choice, a typed confirmation or a checklist.

An action that asks something before it calls the server, such as Send on an invoice that shows what goes out, needs no component of the app's own. Its dialog is a layout, written in JSX like a [composed page](/reference/layouts/) and served in `/api/meta`; its button is a flow, a list of steps the view declares.

```tsx
/** @jsxImportSource @protobase/layout */
import { Dialog, Errors, Field, FunctionData, Select, dialog } from '@protobase/layout'

export const sendInvoice = dialog(
  'send_invoice',
  <Dialog title="Send invoice" description="Send it from your own mailbox?">
    <FunctionData name="preview" function="send-preview" query={{ id: '{{id}}', from: '{{@form.from}}' }}>
      <Select name="from" label="From" choices="{{senders}}" value="{{from}}" emptyText="Your mailbox’s own address" />
      <Errors />
      <Field source="subject" label="Subject" />
      <Field source="message" label="Message" emptyText="No message" />
    </FunctionData>
  </Dialog>,
)
```

```ts
a.flow('send_invoice', {
  label: 'Send',
  icon: 'send',
  mailbox: true,
  when: "status = 'draft'",
  steps: [{ dialog: 'send_invoice' }, { call: 'send-invoice', body: { id: '{{id}}', number: '{{@data.preview.number}}', from: '{{@data.preview.from}}' } }],
})
```

The dialog reads the preview from the API function `send-preview`, again whenever From changes. Send posts to `send-invoice` with what the dialog showed. A problem either function answers shows in the dialog, which stays open.

## Dialogs

A dialog asks only for a line of text, an email address, a number, a date, a choice, a typed confirmation or a checklist.

`dialog(name, tree)` from `@protobase/layout` is a dialog layout: one `<Dialog>` element, compiled to data like `page()`. Export it from `config/index.ts` like a page. `name` is what a flow's `{ dialog: '<name>' }` opens: a lowercase letter, then letters, digits, `_` and `-`.

| `<Dialog>` | |
| --- | --- |
| `title` | The dialog's title. Required. |
| `description` | The text above what it asks, as an action's `confirm` is. |
| `close` | The button of a last dialog that only shows something, such as **Done**; **Close** by default. |
| `submit` | Its button's words as lines, the first whose `when` holds, such as `[{ when: '@form.sending', text: 'Saving…' }]` while its calls run, beside the spinner; the flow's label when none holds. Its conditions read the form's [state](/reference/state/). |
| `submitDisabled` | A condition over the form while which its buttons are held, rather than saying what is missing when pressed, such as `NOT @form.valid`. |
| `button` | `false` draws no button of its own, as its `ChoiceButton`s answer it: **Close**, or `close`, alone beside theirs. A [condition](/reference/state/) draws its button only while it holds, such as `@data.servers.any = true`, with **Close** alone otherwise, as when a sentence takes the whole form's place because a read found nothing to choose. |
| `holdCancel` | `true` holds **Cancel** while its calls run, for a dialog that must not close mid-save; by default it stays usable. Esc still closes it. |
| `closeButton` | `true` draws an × in its header that closes it, named **Close**, as a phone's sheet has. |
| `initialFocus` | `close` puts focus on that × as it opens, in place of its first input, and draws the × too; `none` leaves focus where it was. |
| `opensAfterRead` | `true` opens it once its function reads answered, so it shows filled in, rather than opening first and filling in as they answer. |
| `holdClose` | `true` holds it while its calls run: Esc and a press outside do nothing, and **Cancel** is held, such as a move that must not be left half done. |
| `back` | In a flow, a button of these words, such as `Back`, that goes back to the dialog before it, as it was answered; what was answered here is kept too, for when the person comes forward again. See [Going back](#going-back). |
| `backTo` | With `back`, the earlier dialog of the flow it goes back to, by name, such as the repository's after a check stopped. |
| `stays` | Stays open once its calls ran, with **Close** alone, so what it holds can say how they went, such as `<Show when="@form.sent">The move is on its way.</Show>`. A condition over what the flow's calls answered stays only while it holds, such as `stays="@data.change.unchanged = true"` for a plan change that left the app as it was, and the dialog reads the answer as `@action.<flow>.answer.<call>`, such as `{{@action.upgrade.answer.change.reason}}`; else the flow ends as without it. |

Its button reads the flow's label, such as **Send**, next to **Cancel**. The last dialog of a flow whose button would run nothing, no call and no go step after it, only shows something, such as steps to copy: it has **Close** alone, or the `Dialog`'s own `close` text, such as **Done**.

A dialog opens on the record its flow runs on, which is its `@root`: `{{id}}` and `{{@root.title}}` read that record, as a [record page's blocks](/reference/layouts/#record-pages) do. A dialog of a [shell action](/reference/shell/#actions) opens on no record, and reads only its inputs, its function reads and what the calls before it answered. It holds any block a record page's tree takes, `<Trans>` included, besides its own: `FunctionData`, the inputs and `Errors`, which only a dialog takes. An `Action` in it runs any of the caller's actions on the record but a flow, since a dialog opens no other dialog.

The server checks each dialog when it starts, inside the record of every resource whose flows open it, as it checks a page: a function the app does not have, an input or read a slot names that the dialog does not have, and a field the record does not have stop it, naming the place: `Dialog "send_invoice" on invoices: <Dialog> › <FunctionData name="preview">: no function "send-previw"; add functions/send-previw.ts`. `/api/meta` sends each user the dialogs of the flows they get, once per resource, without what they cannot use: a `FunctionData` whose function they may not call is left out with what it holds. When what is left still reads an input or function read that was left out, such as a choice list or a call's body from a preview they may not call, the dialog and the flows that open it are left out too.

## Function reads

`<FunctionData name function query>` reads `GET /api/functions/<function>` with `query`, from the API that serves the record's resource.

- **Its answer is a record.** Its children read the answer as a `RecordCard`'s children read its record: `<Field source="subject" />`, `<Show when="from_refused = true">` and `{{from}}` read the answer's keys. A bare name reads the answer before the record around it; `../number` or `@root.number` reads the record's.
- **`@data.<name>` reads it elsewhere**, in the dialog and in the flow's later steps, such as `{{@data.preview.number}}`.
- **It reads again** when a value its `query` holds changes, such as an input's `{{@form.from}}`. An answer to an earlier query that comes in late is dropped, and the dialog shows the last answer while the next one loads.
- **A slot without a value leaves its parameter out**, so `?from=` is not sent until an address is chosen.
- **A failed read** shows its problem in the form's errors, as a failed call does.
- **One answer serves every read of it.** Reads of one function with one query from one API share their answer, wherever they sit: one in a record page's part that the [shell](/reference/shell/)'s `data` reads too, such as the workspace's billing in the top bar, draws at once from what the page holds, with no spinner or `loading` line first, while it reads again behind it.

### Outside a dialog

A `FunctionData` draws on a [composed page](/reference/layouts/), in a record page's [blocks](/reference/layouts/#record-pages) and in the [shell](/reference/shell/)'s trees too, such as a key or a plan a platform's function answers live, which no record holds. There its children read the answer as they do in a dialog, `@data.<name>` reads it inside it, a `{{…}}` of its `query` reads the page's record and parameters, and an `Action` or a flow inside it runs on the page's record. A failed read says so where it would draw. A [`Refresh`](/reference/blocks/#refresh) around it reads it again with the page's other reads.

- **It is read once for its block**, as the block draws, never once per row: one in a row of a `CardRow`, a `RecordRepeater` or a graph's nodes stops the config from loading; put it around them.
- **It is no part of `/api/meta`**, which only prunes it: a caller who may not call its function gets the page without it and what it holds.
- **It takes no input**: inputs and `Errors` stay a dialog's.
- **A failed read says so where it would draw**, under "Could not load" over what the server said, or under `failed`, the app's own sentence, such as `failed="Could not read what would be promoted"`. With `failure="line"` it says only what the server said, in a red line, and `failureClassName` gives that line the app's own look, such as `text-[13px] text-danger-text`; `loadingClassName` does the same for its `loading` line. The refusal's words are also `@read.<name>.error`, for a line of the page's own.
- **While it first reads** it shows a spinner, or `loading`, a line of its own such as `loading="Loading…"`, or with `loading={false}` nothing, so its whole answer appears at once. Another block that waits on it reads its [state](/reference/state/): `<Show when="NOT @read.billing.loading">` draws once the read named `billing` first answered.

<gap>A page's text form, and `page_text` over MCP, cannot show what a function read outside a dialog answers because calling functions for a page's text is not implemented; they show what it holds without the answer.</gap>

The dialog's read plan lists each function read beside its record reads (`reads.functions`: `{ block, name, function, query }`). The record reads start as the dialog opens, and each function read as its block draws: one inside a `Show` that does not hold reads nothing, and its `@data.<name>` holds nothing, until it draws.

## Inputs

Each input is named by `name`, which `@form.<name>` reads and a problem's `field` names, and takes `label`, `help`, `required` and `defaultValue`. Their texts and default take `{{…}}` slots, filled where the input draws, so inside a `FunctionData` from its answer. A default may read another input, such as `defaultValue="Re: {{@form.topic}}"`, but not itself, directly or through other inputs' defaults: the server refuses that when it starts.

| Input | Asks for |
| --- | --- |
| `<Input name label type?>` | A line of text, or with `type` `multiline` several lines in a box that grows with them, `@form.<name>` keeping their line breaks, where Enter starts a line and Ctrl or Cmd with Enter sends the form, as its button does (`aria-keyshortcuts`), `email` one email address, `number` a number, or `date` a date typed as `YYYY-MM-DD`, as a date field's editor takes it, such as `defaultValue="{{due_on}}"` from the record or a date a function read answers. With `type` `secret`, a secret such as an API key, and `secret-multiline` one of several lines, such as a `.env` file's variables, each [kept to its call](#secrets); `password` is a secret in the browser's own password field, which a screen reader announces as one and a password manager may save, as its `autoComplete` says: `new-password` (default), `current-password` or `off`. `checkbox` is a box to tick with its label beside it, `@form.<name>` `true` while ticked and `false` else. |
| `<Select name label choices value? emptyText?>` | One of `choices`. |
| `<Segmented name label choices>` | One of a few `choices`, side by side. |
| `<TypedConfirm name label value>` | The text `value`, typed, such as `value="{{name}}"` for the name of what the flow deletes: the flow goes on only once what is typed is that text, spaces around it aside. |
| `<Checklist name label choices all?>` | A box to tick for each of `choices`; `@form.<name>` is the list of the ids ticked, in the choices' order. With `all`, the flow goes on only once every box is ticked, a sign-off that covers each detail. |
| `<RecordInput name label resource can? multiple?>` | A record of `resource`, picked from a box that searches its records by their search fields or title as you type, as a relation's picker does; `@form.<name>` is its key, a number for an integer key. With `multiple`, several, each a token to take off again, and `@form.<name>` the list of their keys, such as the hosts a page form's `each` makes one record for. With `can`, such as `can="deploy"`, it offers only the records the person's role allows that on, in the organization of each, and what it is sent to must refuse the others: see [Picks by role](/reference/access/#picks-by-role). A caller who may not read the resource does not get the input. |
| `<ItemsInput name label items itemKey? listKey? heading? detail? tick? blocked? blockedText? ticked? pick? more? countText?>` | Items to pick, each with inputs of its own, such as the VMs another host has to import, each with the name it gets. Each item shows under its `heading` with its `detail`, their `{{key}}` slots reading the item, a **Yes** and **No** to tick it, named `tick`, and while it is ticked its children, which sit in the item and whose inputs are its own: `@form.<input>` inside one reads that item's. An item for which `blocked`, a condition over it such as `power = 'on'`, holds cannot be ticked and shows `blockedText`. `items` is one slot holding a list, such as `"{{@data.file.vms}}"`, or `{ function, query? }`, an API function answering `{ items, total?, next_page_token? }`, read again with `page_token` by a button named `more` under "2 of 3", or `countText` such as `"{shown} of {total} VMs"`, while there are more. With `{ function, body }` instead, each page is read by `POST` with the body, its slots filled and `page_token` among it, so what it holds, such as a session with another host, never sits in an address or a server's log of one. `@form.<name>` is the list of the items ticked, each the item with its inputs' values on top, so a page form's `each` makes one record of each, its body reading `{{@form.<name>.name}}`. Each item keeps its tick and answers when the list is read again while all it holds is the same; name the key that tells the items apart, such as `itemKey="id"`, for ones of which something may change, such as whether a VM runs. Items a function answers are others once its query or body changes, and start afresh. Items one slot holds are others too unless the list only grew; with `itemKey` such a list takes `listKey` too, a text that says what it belongs to, such as `listKey="{{@form.host}}"`: while it stays the same the list is the same one, read again, and once it changes every tick and answer goes, though the next host's VMs have the same ids. With `ticked`, each item starts ticked; `required` refuses none ticked; with `pick` `false`, every item is taken, with no box to tick. One may sit in another's item, such as each NIC of a VM asking which network it joins, its value then a key of that item. An input's `label` and `help` read the item's keys too, such as `label="NIC {{mac}}"`. A secret input sits outside it. |
| `<ChoiceButton name value label variant? disabled?>` | A button that answers the input `name` with `value` and presses the dialog's own button, such as **Choose** on each plan of a [function read](#function-reads)'s answer: `value="{{id}}"` in the rows of a `RecordRepeater` is each row's, and the flow's call after the dialog reads the one pressed as `{{@form.plan}}`. `disabled`, a [condition](/reference/state/), holds it while it holds, such as a plan the app cannot move to. A dialog its `ChoiceButton`s answer takes `button={false}`: it then has no button of its own, only **Close** beside theirs. A refusal of the call after it shows in the tile pressed with `<Show when="@form.failed AND id = @form.plan">{'{{@form.error}}'}</Show>`. It sits in a dialog or a page's `Form`; its text form is its label. |

- **`choices`** are `{ id, name }` objects, as `SelectInput` takes them, or texts, each its own `id` and `name`. A choice's `description` is a line under it that says what it means: a `Select` with one offers its choices as a list of cards, each its name over its line, instead of a dropdown. A `Select` with `cards` offers its choices as cards too when they hold their name alone, such as the workspaces a connection may go to. With `cards="radio"` each card shows its radio button before its name, its line under the name in the text's own size, and the chosen card is marked by its radio alone, its border, background and name as the others', such as the workspace a device joins with "Joins at once." under it. With `cards="ring"` the cards show their radio too and the chosen card is ringed. With `legend`, its cards are a fieldset whose legend is its label, which a screen reader calls a group, in place of a radio group under its label. A choice's `details` are lines its card shows under its line, each of its own, such as the hosts a production choice gives: `{ id: 'own', name: 'Its own production', description: 'A copy apart from the preview.', details: ['shop.example.com', 'shop-api.example.com'] }`. A `Select`'s choice may also hold `images`, links to pictures that show it, such as screenshots of what a start choice makes: `{ id: 'shop', name: 'Shop', images: ['/shots/shop.png', '/shots/shop-orders.png'] }`. Its card draws them under its line, stepping one by one by their arrows, each named by the choice and its place for a screen reader, and a click on one chooses the choice; on a phone the cards stack and the pictures swipe. A function's answer may hold them too. The text form leaves them out, as it draws no pictures, and the server stops at startup on `images` in a `Segmented`'s choices, which have no room for them. One slot, such as `"{{senders}}"`, holds a list from the answer and keeps it a list. A `Select`'s may also come from a function: see [Choices from a function](#choices-from-a-function).
- **`coversAll`** on one `Checklist` choice puts it first, apart from the others. For example, add `{ id: 'manage', name: 'Manage all notebooks', coversAll: true }` to the choices. Ticking it checks and disables every other box. Unticking it restores the previous selection. While it is checked, `@form.<name>` includes its own id and every other id shown, in the order supplied. This includes boxes loaded with **More**. Only one choice may set `coversAll: true`, even across pages.
- **A checklist's `defaultValue`** is the ids ticked to start with, a list or one slot holding one, such as `defaultValue="{{checked}}"`; `required` refuses it with none ticked.
- **`transform`** on an `Input`, `lowercase` or `uppercase`, changes what is typed as it is typed; **`pattern`**, a regular expression the whole answer must match, refuses it otherwise with `patternText` under it (`invalid-pattern`); and **`changed`** refuses it while it is still its starting value (`unchanged`), such as a rename that leaves the name as it was. **`patterns`** on an `Input` are rules its answer must each match, `{ match, text }`, a regular expression and its own words, checked in order, such as `[{ match: '^[a-z0-9-]+$', text: 'Use lowercase letters, digits and hyphens' }, { match: '^(?!.*--)', text: 'Use one hyphen at a time' }]`; with `checkAs="trimmed-lowercase"` they check the answer trimmed and lowercased, as the call will take it, without changing what is typed. `changed` compares as the patterns check, so the current address typed in capitals or with spaces is unchanged too. **`live`** shows its first problem in place of its help as it is typed, after any refusal the form keeps, and leaves the help while the answer is unchanged, an empty answer's too, in `requiredText`'s words, such as "Choose an address"; with `submitDisabled="NOT @form.valid"`, the button waits until none holds. A dialog or a page form that refuses an answer as it is sent moves the focus to the first input it refuses, as the browser's own check does. **`browserChecks`** on an `Input` refuses an answer left out (with `required`) or no email address (with `type` `email`) in the browser's own words, such as "Please fill out this field.". As the browser's own check does, its words are said as an alert, and it holds no button: pressing it again moves the focus back to the input and says them again. **`spin`** on a `number` `Input` draws the browser's own number field with its arrows, which a screen reader calls a spin button, such as a mail server's port. **`minLength`** refuses an answer with fewer characters (`too-short`) in the browser's own words, as a field with `minlength` says it, such as a reason of at least 10. **`requiredText`** on a required `Select` is what it says when nothing is picked, such as `Pick the person from the app's users`. With `submitDisabled="NOT @form.valid"` on its form, the button is held until all hold.
- **`scan`** on an `Input` adds a button that opens the camera and reads a barcode or QR code into it, as a field's [`.scan()`](/reference/ui-config/#scanning-a-code) does. With `type` `multiline` each code goes on a line of its own, and the camera stays open until **Done**.
- **`takesRefusal`** on an `Input` says a refusal of the form's that names no input, such as a server's `{ error: { message } }`, in place of the input's help, in red and as an alert, rather than in the form's error box. It does not mark the input invalid, and while it shows, the input's `live` problem waits. With the form's `keepRefusal` it stays as the person types, until the next send. The first input that takes refusals, of those that draw, says them.
- **`placeholder`** on an `Input` is a hint in its empty box, such as `/srv/vms`, its `{{…}}` slots filled where it draws, and **`trim`** takes the spaces off both ends of what is typed, such as a host name pasted with a space.
- **One input in each branch** of a `Show` or a `Switch`, by the same `name`, asks for one answer in other words, such as a storage pool's folder as a directory or as an NFS mount point: it keeps what was typed as the branch changes.
- **`label={false}`** shows no label, and no lone required mark, for an input whose own content names it, such as a checklist whose boxes say what each covers; a required one left empty says only that it is required.
- **`defaultValue`** is the input's form value until it is changed.
- **`look="card"`** on an `Input` of `type="checkbox"` draws it as a bordered card, the box beside its label in bold over its help, all of it one label, so a press anywhere on the card ticks the box, such as a new auth key's **Reusable** and **Pre-approved**.
- **`suffix`** on an `Input` is fixed text inside its box after what is typed, its `{{…}}` filled where it draws, such as `.{{@data.domain.name}}` after an app's address; it is shown and never sent.
- **`labelHidden`** shows no label over an input, as `label={false}` does, yet names it by its `label` to a screen reader, such as a rename's box whose dialog title already says what it is.
- **`value`** on a `Select` is the value it shows from a read, such as `"{{from}}"`, without holding it: `@form.from` stays empty, and a query that reads it leaves it out, until another is chosen. A value that is none of the choices is offered first.
- **`emptyText`** names a `Select`'s empty choice, offered while its value is empty, as react-admin's `SelectInput` names it.
- **`none`** is a `Select`'s sentence in place of its choices once it read none, under its search box if it has one, such as `none="No user matches"` or `none="No other server can take it."`. A function's choices with a `description` draw as two lines each, such as a person's email over their name.
- **A dialog that may not be used** says so before anything is typed: a `FunctionData` first in it reads the reason, and `<Show when="NOT @read.may.value.allowed">` with `submitDisabled="NOT @read.may.value.allowed"` says it and holds its button.
- **An input a `Show` hides** keeps its value, its `defaultValue` until it is changed, so `{{@form.signature}}` still reads it. A `defaultValue` with a slot in it is filled where the input draws, so an input hidden from the start holds none until it first draws.

A `Dialog` with `submitDisabled="NOT @form.valid"` holds its buttons until every input it shows is answered as these checks want, rather than saying what is missing when pressed, such as **Approve** until each box of a sign-off `Checklist` with `all` is ticked; a page's `Form` and an `Action`'s dialog take it too. `@form.valid`, `@form.filled` and the form's other [state](/reference/state/) read the form as it is now.

Before the flow goes on, the browser refuses a required input left empty (`required`), one that is no email address (`invalid-email`), number (`invalid-number`) or day of the calendar as `YYYY-MM-DD` (`invalid-date`), a typed confirmation that is not its text (`not-typed`, with that `text`) and a checklist with `all` with a box left (`not-all-ticked`), each under its input. <gap>A dialog cannot ask for a time of day or a custom input because only `Input`, `Select`, `Segmented`, `TypedConfirm`, `Checklist`, `RecordInput` and `ItemsInput` are implemented.</gap>

```tsx
<Dialog title="Delete app" description="This deletes the app and everything in it.">
  <TypedConfirm name="confirm" label="Type the app's name to delete it" value="{{name}}" />
  <Checklist name="checked" label="I understand" choices={['Its data goes too', 'Its address is freed']} all />
</Dialog>
```

### Secrets

An input's `help` may be lines, `[{ when, text }, …]`, of which it shows the first whose `when` holds, filled as it is typed, such as what a name becomes once it holds one, which a `FunctionData` beside it works out from `{{@form.name}}`:

```tsx
<FunctionData name="slug" function="app-slug" query={{ name: '{{@form.name}}' }} />
<Input name="name" label="Name" help={[{ when: "@form.name:* AND @form.name != ''", text: 'Its address: {{@data.slug.slug}}' }, { text: 'Letters, digits, spaces.' }]} />
```

`disabled` greys an `Input` while a condition holds, and `value`, lines, makes it show and send another value while one of them holds, its `{{…}}` filled where it draws; what was typed comes back once none holds. While "Add yourself" is ticked, the address is the person's own:

```tsx
<Input name="myself" type="checkbox" label="Add yourself" />
<Input
  name="email"
  label="Email"
  disabled="@form.myself = true"
  value={[{ when: '@form.myself = true', text: '{{@data.me.email}}' }]}
  help={[{ when: '@form.myself = true', text: 'Your own console address.' }, { text: 'Who gets the invitation.' }]}
/>
```

The server stops at startup on a condition that is none or names what the form does not have.

`<Input name="value" type="secret" />` asks for a secret, such as an API key: the box shows discs, and browsers and password managers do not offer to save or fill it. Its value goes only to the calls of its own dialog's buttons, its [more buttons](#more-buttons) included, such as `{ call: 'set-secret', body: { value: '{{@form.value}}' } }`, and to a [`FunctionCall`](#calls-before-the-button)'s body; in a page's `Form`, to its `body` too. A text, condition or function read of the dialog, a later dialog or call, or a go step that reads it stops the config from loading, and the steps after its button do not hold it. It takes no `defaultValue`, and a dialog closed and opened again starts it empty. When an error of a call or a `FunctionCall` repeats the value, the dialog or the page's `Form` shows discs in its place. `type="secret-multiline"` is the same for a secret of several lines, such as a `.env` file's variables: a box that grows with them, every character a disc, its line breaks kept in `@form.<name>` for the call.

### Choices from a function

A `Select`'s `choices` may be `{ function, query?, search? }`: the list of choices the API function answers to `GET /api/functions/<function>` with `query`, its slots filled where the input draws and read again when a value in it changes, as a [function read](#function-reads) is. With `search`, the input has a search box over its list, and the text typed in it goes to the function as that query parameter once the person pauses typing, so a long list, such as an organization's members, is searched on the server rather than sent whole. With `combobox`, the `Select` is one box to type in that lists what the function answers under it, each choice's `description` on a line of its own, picked with the arrows and Enter, as a combobox does. Its list opens once a search of `searchFrom` characters answered, `none` its words when nothing matches, such as `No user matches`, and a refused search is said under it in place of the list. `searchFrom` is the fewest characters typed before it searches, such as `2`, and it offers nothing until then; `searchLabel` is what a screen reader calls the search box, such as `Their email or name`, and `searchPlaceholder` its hint. An answer to an earlier text that comes in late is dropped, and a failed read shows its problem in the form's errors.

```tsx
<Select name="user" label="Sign in as" choices={{ function: 'app-users', query: { app: '{{id}}' }, search: 'q' }} />
```

The function answers a list of choices, `{ id, name }` objects or texts. The server checks at startup that the app has the function, and a reader who may not call it gets the dialog without the input, and without the flow when a step reads it.

A `Checklist`'s `choices` may be `{ function, query? }` too, its boxes what the function answers, page by page: an answer of `{ choices, next_page_token }` has more, and **More** under the boxes reads the next with `page_token` as a query parameter, adding its boxes to those shown; a list is the only page. A change of a value its query reads starts again from the first page. Its boxes are all there to tick, so it takes no `search`, and none of them is known before it is read, so it takes no `all`.

```tsx
<Checklist name="vms" label="VMs to import" choices={{ function: 'source_vms', query: { session: '{{@data.session.id}}' } }} />
```

### Calls before the button

`<FunctionCall name function label body?>` is a button among the inputs that posts `body` to an API function as it is pressed, its `{{@form.<input>}}` slots filled from the form then, all its inputs by name without one. It is one of the places a [secret](#secrets) goes, such as a password that opens a session with another service. The answer is `@data.<name>` for what follows it, and its children draw in it once it answered, as a [function read](#function-reads)'s do, such as the choices the session lists; a `422` answer's `errors` show under the inputs they name. Pressing it again asks again. It sits in a dialog or a page's [`Form`](/reference/blocks/#forms-on-a-page), and the server checks the function at startup; a reader who may not call it does not get it. Its text form is its label over its children.

It waits for the inputs it `needs`, such as `needs={['address']}`, its button held until each holds a value; it takes those it `clears` back to their `defaultValue`, empty without one, once it answered, such as a password the session it opened no longer needs; and the form forgets its answer, with the children drawn in it, when one of the inputs it `resetOn` changes, such as another host for a session with the first, a clear included and whether or not the call shows then. Each names an input of its form. A `<Confirm name label>` among its children is a button whose press is its answer, `true`, which then shows no more, such as **This is the host's key** once the person has compared the key it read; `<Show when="@form.key_ok">` shows what comes next, and a later read's `clears` empties it again. A page form with `submitDisabled="NOT @form.valid"` holds its own button until every input it shows is answered as its checks want. With `again={{ label, clears? }}`, once it answered its button gives way to one of that label that starts over, such as **Connect to another host**: it forgets the answer, with what its children drew, and takes the inputs it `clears` back to their defaults, which counts as their change for other calls' `resetOn` and for answers kept in the address. Inputs put under `<Show when="isNull(@data.<name>)">` hide while it holds an answer and show again then.

```tsx
<Form submit="Import" create="vm_imports" each="vms" body={{ source_vm: '{{@form.vms}}', session: '{{@data.session.id}}' }}>
  <Input name="address" label="Source host" required />
  <Input name="password" label="Root password" type="secret" required />
  <FunctionCall name="session" function="source_connect" label="Connect" body={{ address: '{{@form.address}}', password: '{{@form.password}}' }}>
    <Checklist name="vms" label="VMs to import" required choices={{ function: 'source_vms', query: { session: '{{@data.session.id}}' } }} />
  </FunctionCall>
  <Answered title="Importing" />
</Form>
```

## Errors

The form collects every error: its own checks, a failed read and a failed call. An error that names an input, as a problem's `errors: [{ field, code, params }]` does, shows under that input; the others show in `<Errors />`, where it sits. Without an `<Errors />`, the form shows them as its first child. While a check or a failed read is open, the dialog's button is held; a failed call leaves it active, so pressing it again tries again. Changing an input clears its own error and the last call's, and a read that succeeds clears its own.

An error is worded by the app's texts under `errors.<code>`, formatted with its `params`, such as `"errors.from-refused": "You may not send from {from}"`; without that text, the problem's message shows. A problem without `errors` is one error, its type's slug as its code and its `detail` as its message. A function may also refuse inputs with a plain `422` whose JSON body names a message per input, `Response.json({ errors: { pin: 'That PIN is not right' } }, { status: 422 })`: each message shows under the input it names, as the problem `invalid-input` with those errors, and the dialog stays open. A failure that is no problem, such as a lost connection, shows as the app's other errors do.

<gap>A problem's errors cannot show under an input of an earlier dialog of the flow because routing errors back to earlier dialogs is not implemented; they show in the current dialog's `<Errors />`.</gap>

## Flows

A flow that opens a dialog runs on one record's button only, not on a list's selection or row menu.

With `quiet: true` a flow ends without the done toast: its last dialog closes and the page reads again, such as a rename whose new name the page then shows.

With `report` a flow's failure goes to the app's error tracker (`PROTOBASE_SENTRY_DSN`, see [the CLI](/reference/cli/)) too, wherever its button is and however the failure is shown: `report: true`, or `report: { tags: { button: 'open_button' } }` to tag it as its own beside the app's tags. A step-up the person closes, or one the server asks for before the call goes again, is no failure.

A refusal that is no fault, such as a signed-out person or an ended trial, is shown but left out of the report when `except` names it by its problem's slug or HTTP status, and `contexts` sends named sets of keys that describe the failure, their `{{field}}` slots filled from the record the flow runs on:

```ts
a.flow('open', {
  label: 'Open',
  steps: [{ call: 'open-app', body: { app: '{{id}}' } }],
  report: { except: ['unauthenticated', 'trial-ended', '409'], contexts: { open: { app: '{{id}}', button: 'app-list' } } },
})
```

With `reload: true` a flow ends by loading the page in full once its last call answered, in place of reading it again and the done toast, such as Cancel plan on a page that reads the plan it shows only as it loads. It takes no go step, which ends the flow elsewhere; together they stop startup; a go step's own `reload` loads its place in full instead.

`a.flow(name, { label, steps, icon?, mailbox?, quiet?, reload?, report?, when?, otherwise?, reason?, variant? })` is a button of the view that runs `steps` in order on the record:

| Step | Does |
| --- | --- |
| `{ dialog: '<name>', buttons?, when? }` | Opens that dialog and waits for its button; `buttons` are [more buttons](#more-buttons) beside it. |
| `{ call: '<function>', body?, name?, when? }` | Posts `body` to that API function; with `name`, the steps after it read its answer as `{{@data.<name>.<key>}}`. |
| `{ switchOrganization }` | The session works in that organization from now on, such as `'{{organization_id}}'`; see [Switching the organization](#switching-the-organization). |
| `{ go, newTab?, replace?, reload? }` | Ends the flow by going where `go` says; see [Going where a call says](#going-where-a-call-says). With `replace`, it goes there in place of this page in the history, keeping where the page is scrolled, such as this page's own address with a parameter the answer gave: `{ go: { kind: 'page', page: 'promote', params: { promotion: '{{@data.start.id}}' } }, replace: true }`, so a reload, or coming back later, keeps following it. With `reload`, it loads that place in the app in full, as the browser loads a new address, rather than opening it in the page, such as staff's Open that switches the organization and then loads its dashboard: `[{ switchOrganization: '{{id}}' }, { go: { kind: 'page', page: 'dashboard' }, reload: true }]`. It goes with `replace`, not with `newTab` or an `https:` or `mailto:` URL, which load in full already. |

A call's `body` takes `{{field}}` of the record, `{{@form.<input>}}` of the dialogs before it, `{{@data.<name>.<key>}}` of their function reads and the answers of the named calls before it. A call's `name` is not a function read's of the flow's dialogs, nor another call's. The dialogs' own blocks do not read it, except a dialog that opens on no record, of the [shell](/reference/shell/#actions) or a [page's own action](/reference/layouts/#a-pages-own-actions), which shows what the calls before it answered, such as a key made once. A value that is one whole slot keeps its type, so `'{{id}}'` stays a number; a value that is one whole slot without a value leaves its key out, so a `null` From is not sent, while a slot inside longer text is filled as text, an empty one as nothing. The calls before the first dialog run as the flow's button is pressed, before that dialog opens; a call's problem shows as a failing action's does, and the flow stops. The calls after a dialog run as its button is pressed, with the dialog open: a call's problem shows in it, and the dialog stays. Pressing the button again runs all of that dialog's calls again, those that succeeded before included, so make them safe to repeat. After the last, the flow ends as an action does, and a toast says it is done. As its calls may change anything their functions reach, the page then reads again everything it shows, records, related lists and function reads alike, so nothing on it stays as it was before them, with no reload of the page. A flow without a dialog runs its calls as soon as its button is pressed, after its `confirm` question when it has one.

### Steps that run while a condition holds

A dialog step or a call step with `when` runs only while that [condition](/reference/layouts/#conditions) holds on what came before it: the record's fields by name, the inputs of the dialogs before as `@form.<input>` and the named calls' answers as `@data.<name>.<key>`. A call whose `when` fails is not posted, and its `name` holds nothing. A dialog whose `when` fails does not open: the calls after it run with the button before, and when it was the last, the flow ends there, going where its go step says. So one flow asks a question only of some, such as which app is production for Pro and Business plans and not for Starter:

```ts
a.flow('upgrade', {
  label: 'Upgrade',
  steps: [
    { dialog: 'plans' },
    { dialog: 'production', when: "@form.plan != 'starter'" },
    { call: 'app-checkout', name: 'checkout', body: { plan: '{{@form.plan}}', production: '{{@form.production}}' } },
    { go: '{{@data.checkout.path}}' },
  ],
})
```

A flow's first dialog always opens, so it takes no `when`; the server stops at startup on one, and on a condition that names an input no dialog before asks for, or an answer no call before names. Over MCP, `run_action` skips the same steps, and checks a conditional dialog's answers only once it opens.

### Going back

A dialog with `back` has a button of those words at its start that goes back to the dialog shown before it, or with `backTo` to the earlier one of that name, as each was answered. What was answered in the dialog it leaves is kept, so coming forward again finds it filled in, and the calls after go with what is answered then. Back is there after a call refused the dialog's button too, so the person can change an earlier answer, and on a dialog that a step's `when` opens after a call, such as a check that stopped. The flow's first dialog has no Back.

```ts
steps: [
  { dialog: 'account' },
  { dialog: 'repository' }, // Dialog({ title: 'Repository', back: 'Back', ... })
  { call: 'check-repo', name: 'check', body: { account: '{{@form.account}}', repository: '{{@form.repository}}' } },
  { dialog: 'diverged', when: '@data.check.diverged = true' }, // Dialog({ back: 'Pick another repository', backTo: 'repository', ... })
  { call: 'link-repo', body: { account: '{{@form.account}}', repository: '{{@form.repository}}' } },
]
```

### A call that ends the flow in the app's words

A call step's `failed`, `{ text, link?, to? }`, says how the flow ends when that call fails, such as one after the call that made the record: the flow stops, its dialog closes, and a notice says `text`, its slots filled as the call's body is, over what the server said, with a link `link` to `to`, an address in the app. Over MCP, `run_flow` answers the same words, as `ended`, and where the link leads.

```ts
steps: [
  { dialog: 'new_app' },
  { call: 'create-app', name: 'app', body: { name: '{{@form.name}}' } },
  { call: 'connect-repo', body: { app: '{{@data.app.id}}' }, failed: { text: '{{@form.name}} is created, but its repository was not connected', link: 'Open its page', to: { kind: 'record', resource: 'apps', key: '{{@data.app.id}}' } } },
]
```

The server stops at startup on a `failed` that is not words, or has a link without a place or a place without a link.

### More buttons

A dialog step's `buttons` are buttons beside the dialog's own, such as one that tries a mail server's settings before the flow saves them. Each is `{ label, calls }`: pressing it checks the inputs as the dialog's own button does, then posts its `calls` in order, their bodies filled as the own button's calls are, with the dialog's inputs, its [secrets](#secrets) included, as it is a button of that dialog. The dialog stays open: a toast says it is done, or with `ran` a line under the inputs, its `{{…}}` filled from the form, such as `ran: 'The server took the test email: it is on its way to {{@form.to}}.'`, until an answer changes; its run is the form's send, which `@form.sending`, `@form.sent` and `@form.failed` read. `ran` may also be lines, the first whose `when` holds. A call of the button with a `name` is read by its lines as `@data.<name>`, and `refused` lines show the first that holds as the dialog's red line, as a failure does, for a call that answers yet refuses, such as `refused: [{ when: '@data.test.delivered = false', text: '{{@data.test.error}}' }]` beside `calls: [{ call: 'test-mail', name: 'test' }]`. `checks: false` sends without checking the inputs first, such as a test email sent before the sender is right. `sending` is its text while its calls run, such as **Sending…**; `failure: 'line'` shows a refusal that names no input as a red line under the inputs, the server's words alone, until an answer changes; and `place: 'start'` puts it at the dialog's start, before **Cancel**. A call's problem shows in the dialog, under the input it names, so the person can change what it refused and press again or go on.

```ts
a.flow('set_mail_server', {
  label: 'Save',
  steps: [
    { dialog: 'mail_server', buttons: [{ label: 'Send test email', calls: [{ call: 'test-mail', body: { host: '{{@form.host}}', password: '{{@form.password}}' } }] }] },
    { call: 'set-mail', body: { host: '{{@form.host}}', password: '{{@form.password}}' } },
  ],
})
```

A call of its takes a `name` only for the button's own `ran` and `refused` lines to read its answer; the steps after the dialog never see what its calls answered. The server checks their functions and slots when it starts, as it checks the flow's own calls, and `/api/meta` leaves out a button whose functions the caller may not call, keeping the flow. <gap>A button beside a dialog's own cannot run over MCP because `run_action` runs only a flow's own steps; it is left out there.</gap>

### Going where a call says

A `go` step comes last and sends the person on once the calls before it succeeded, such as to a sign-in link a call made or the record it created:

```ts
a.flow('open_portal', { label: 'Open portal', steps: [{ call: 'portal-link', name: 'portal', body: { id: '{{id}}' } }, { go: '{{@data.portal.url}}', newTab: true }] })
a.flow('pay_out', { label: 'Pay out', steps: [{ dialog: 'confirm_pin' }, { call: 'pay-out', name: 'payout', body: { pin: '{{@form.pin}}' } }, { go: { kind: 'record', resource: 'payouts', key: '{{@data.payout.id}}' } }] })
```

- **A URL** is filled as a body is: one whole slot is its value as it is, a slot inside longer text is percent-encoded. It must turn out an `https:` URL, which the browser leaves for, a `mailto:` URL, which opens the person's mail app, such as `mailto:{{@data.invoice.email}}?subject=Invoice%20{{number}}`, or a path of the app as its links write it, such as `/orders/4`, which the app opens without reloading. Any other place a call answers, such as an `http:`, `tel:`, `javascript:` or `//host` URL, is refused with an error and nothing opens. A URL that starts with fixed text must start with `https://` or `mailto:`; the server refuses another when it starts.
- **An address**, `{ kind: 'record' | 'list' | 'create' | 'page', ... }` as a link action's `to` takes it, goes to that place in the app, its slots filled from the record, the dialogs and the named calls. The server refuses, when it starts, one the app does not have, and `/api/meta` leaves out the flow for a user who cannot see its resource.
- **`newTab: true`** opens it in a new tab that gets neither the app's window nor its address, and leaves the app where it was.

The flow then ends as an action does. Over [MCP](/reference/mcp/), `run_action` does not go anywhere: it returns the place as `go`, with `new_tab` when it opens a new tab, as a link action returns where it goes. <gap>A `go` step cannot open a new tab once the browser no longer counts the button's press, after calls that took several seconds, because opening the tab before the calls run is not implemented.</gap>

`mailbox`, `when`, `otherwise`, `reason` and `variant` work as on any action. With `mailbox: true` the dialog [offers to connect a mailbox](/reference/ui-config/#actions-that-send-from-someones-mailbox) while none is linked, and a call refused for want of one shows that offer in place of its error. The server refuses, when it starts, a dialog the app does not export, a function it does not have and a slot that reads what is not there. In `/api/meta`, a user who may not call a flow's functions or does not get its dialogs does not get the flow.

### Switching the organization

A `{ switchOrganization }` step makes the session work in another organization from then on, as the organization switcher does, such as staff opening a support ticket's app in the customer's workspace:

```ts
a.flow('open_app', { label: 'Open the app', steps: [{ switchOrganization: '{{organization_id}}' }, { go: { kind: 'record', resource: 'apps', key: '{{app_id}}' } }] })
```

Its value is filled as a call's body is, from the record, the dialogs before it and the named calls before it, and must name an organization the person may work in; the server refuses another, and the flow stops with its problem. Once it switched, the app reads its pages again for that organization, `/api/meta` included, so the steps after it, such as a go step to one of its records, find it, with no reload. It takes an app with [organizations](/reference/auth/#organizations): one without stops startup. Over [MCP](/reference/mcp/), whose session works in the organization its token names, `run_action` refuses a flow with one.

### Step-up

A call to a function that needs a [recent strong sign-in](/guides/api-functions/#recent-strong-sign-in), which the server refuses with `strong-sign-in-required`, asks the person to confirm it's them in the open dialog, with a passkey, their authenticator app's code or an emailed code, whichever their account has, and the dialog's button waits. Once they did, the dialog goes on from the refused call, so the calls before it do not run twice; after Back, or once an answer changed meanwhile, it runs its calls anew with what is answered then. The server alone decides: the flow names no step for it, so a function that starts asking for it needs no change to its flows. A call with no dialog open around it, before a flow's first dialog or in a flow without one, such as a "Download archive" that calls and then goes where the call says, asks the same in a dialog of its own over the page, named by the action's label, or, from an [`Action`](/reference/blocks/#action) with `ask="popover"` on a wide screen, in a panel dropped from its button, then sends that call again; the calls before it are not sent twice. Closing that dialog ends the flow, which then says nothing failed.

A flow's `stepUp` gives that confirmation the app's words, `{ title?, why?, words? }`, `words` as a [`StepUp`](/reference/blocks/#stepup)'s, such as `a.flow('download', { label: 'Download archive', stepUp: { title: "Confirm it's you: this is good for 15 minutes.", words: { codeSent: 'We emailed you a code.', emailNewCode: 'Send another' } }, steps })`. While it asks, the flow's button gives way to it: it neither reads its busy words nor stays held.

A flow of a resource the app draws from a [source](/reference/remote-resources/) runs on the source: its dialogs come from the source's `/meta`, and its function reads and calls go to the source's API. Its dialogs read only the source's texts, so a key the app has too shows the source's text there and the app's on the app's own pages. A link in them to a resource the app does not draw from that source, or to a page, looks like any link, and pressing it shows the error `This resource is not available on the remote server.` instead of opening the app's own.

<gap>A flow that opens a dialog cannot run on a list's selected rows or from a list's row menu because running one dialog for several records is not implemented; its record page and an `<Action>` on one record run it.</gap>

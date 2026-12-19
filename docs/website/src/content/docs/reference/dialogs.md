---
title: Dialogs and flows
description: Server-driven dialogs from JSX layouts, and flow actions that open them and call API functions, with no UI code.
---

A flow runs on one record's button, never on a list's selection, and its inputs are a line of text, an email address, a number or a choice.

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

A dialog asks only for a line of text, an email address, a number or a choice.

`dialog(name, tree)` from `@protobase/layout` is a dialog layout: one `<Dialog>` element, compiled to data like `page()`. Export it from `config/index.ts` like a page. `name` is what a flow's `{ dialog: '<name>' }` opens: a lowercase letter, then letters, digits, `_` and `-`.

| `<Dialog>` | |
| --- | --- |
| `title` | The dialog's title. Required. |
| `description` | The text above what it asks, as an action's `confirm` is. |

Its button reads the flow's label, such as **Send**, next to **Cancel**.

A dialog opens on the record its flow runs on, which is its `@root`: `{{id}}` and `{{@root.title}}` read that record, as a [record page's blocks](/reference/layouts/#record-pages) do. It holds any block a record page's tree takes, `<Trans>` included, besides its own: `FunctionData`, the inputs and `Errors`, which only a dialog takes. An `Action` in it runs any of the caller's actions on the record but a flow, since a dialog opens no other dialog.

The server checks each dialog when it starts, inside the record of every resource whose flows open it, as it checks a page: a function the app does not have, an input or read a slot names that the dialog does not have, and a field the record does not have stop it, naming the place: `Dialog "send_invoice" on invoices: <Dialog> › <FunctionData name="preview">: no function "send-previw"; add functions/send-previw.ts`. `/api/meta` sends each user the dialogs of the flows they get, once per resource, without what they cannot use: a `FunctionData` whose function they may not call is left out with what it holds. When what is left still reads an input or function read that was left out, such as a choice list or a call's body from a preview they may not call, the dialog and the flows that open it are left out too.

## Function reads

`<FunctionData name function query>` reads `GET /api/functions/<function>` with `query`, from the API that serves the record's resource.

- **Its answer is a record.** Its children read the answer as a `RecordCard`'s children read its record: `<Field source="subject" />`, `<Show when="from_refused = true">` and `{{from}}` read the answer's keys. A bare name reads the answer before the record around it; `../number` or `@root.number` reads the record's.
- **`@data.<name>` reads it elsewhere**, in the dialog and in the flow's later steps, such as `{{@data.preview.number}}`.
- **It reads again** when a value its `query` holds changes, such as an input's `{{@form.from}}`. An answer to an earlier query that comes in late is dropped, and the dialog shows the last answer while the next one loads.
- **A slot without a value leaves its parameter out**, so `?from=` is not sent until an address is chosen.
- **A failed read** shows its problem in the form's errors, as a failed call does.

The dialog's read plan lists each function read beside its record reads (`reads.functions`: `{ block, name, function, query }`). The record reads start as the dialog opens, and each function read as its block draws: one inside a `Show` that does not hold reads nothing, and its `@data.<name>` holds nothing, until it draws.

## Inputs

Each input is named by `name`, which `@form.<name>` reads and a problem's `field` names, and takes `label`, `help`, `required` and `defaultValue`. Their texts and default take `{{…}}` slots, filled where the input draws, so inside a `FunctionData` from its answer. A default may read another input, such as `defaultValue="Re: {{@form.topic}}"`, but not itself, directly or through other inputs' defaults: the server refuses that when it starts.

| Input | Asks for |
| --- | --- |
| `<Input name label type?>` | A line of text, or with `type` `email` one email address, or `number` a number. |
| `<Select name label choices value? emptyText?>` | One of `choices`. |
| `<Segmented name label choices>` | One of a few `choices`, side by side. |

- **`choices`** are `{ id, name }` objects, as `SelectInput` takes them, or texts, each its own `id` and `name`. One slot, such as `"{{senders}}"`, holds a list from the answer and keeps it a list.
- **`defaultValue`** is the input's form value until it is changed.
- **`value`** on a `Select` is the value it shows from a read, such as `"{{from}}"`, without holding it: `@form.from` stays empty, and a query that reads it leaves it out, until another is chosen. A value that is none of the choices is offered first.
- **`emptyText`** names a `Select`'s empty choice, offered while its value is empty, as react-admin's `SelectInput` names it.
- **An input a `Show` hides** keeps its value, its `defaultValue` until it is changed, so `{{@form.signature}}` still reads it. A `defaultValue` with a slot in it is filled where the input draws, so an input hidden from the start holds none until it first draws.

Before the flow goes on, the browser refuses a required input left empty (`required`), and one that is no email address (`invalid-email`) or number (`invalid-number`), each under its input. <gap>A dialog cannot ask for a date, a text of several lines, a record of a resource or a custom input because only `Input`, `Select` and `Segmented` are implemented.</gap>

## Errors

The form collects every error: its own checks, a failed read and a failed call. An error that names an input, as a problem's `errors: [{ field, code, params }]` does, shows under that input; the others show in `<Errors />`, where it sits. Without an `<Errors />`, the form shows them as its first child. While a check or a failed read is open, the dialog's button is held; a failed call leaves it active, so pressing it again tries again. Changing an input clears its own error and the last call's, and a read that succeeds clears its own.

An error is worded by the app's texts under `errors.<code>`, formatted with its `params`, such as `"errors.from-refused": "You may not send from {from}"`; without that text, the problem's message shows. A problem without `errors` is one error, its type's slug as its code and its `detail` as its message. A failure that is no problem, such as a lost connection, shows as the app's other errors do.

<gap>A problem's errors cannot show under an input of an earlier dialog of the flow because routing errors back to earlier dialogs is not implemented; they show in the current dialog's `<Errors />`.</gap>

## Flows

A flow that opens a dialog runs on one record's button only, not on a list's selection or row menu.

`a.flow(name, { label, steps, icon?, mailbox?, when?, otherwise?, reason?, variant? })` is a button of the view that runs `steps` in order on the record:

| Step | Does |
| --- | --- |
| `{ dialog: '<name>' }` | Opens that dialog and waits for its button. |
| `{ call: '<function>', body? }` | Posts `body` to that API function. |

A call's `body` takes `{{field}}` of the record, `{{@form.<input>}}` of the dialogs before it and `{{@data.<name>.<key>}}` of their function reads. A value that is one whole slot keeps its type, so `'{{id}}'` stays a number; a value that is one whole slot without a value leaves its key out, so a `null` From is not sent, while a slot inside longer text is filled as text, an empty one as nothing. The calls before the first dialog run as the flow's button is pressed, before that dialog opens; a call's problem shows as a failing action's does, and the flow stops. The calls after a dialog run as its button is pressed, with the dialog open: a call's problem shows in it, and the dialog stays. Pressing the button again runs all of that dialog's calls again, those that succeeded before included, so make them safe to repeat. After the last, the flow ends as an action does: everything shown of the resource reloads and a toast says it is done. A flow without a dialog runs its calls as soon as its button is pressed, after its `confirm` question when it has one.

`mailbox`, `when`, `otherwise`, `reason` and `variant` work as on [`a.action`](/reference/ui-config/#actions-that-send-from-someones-mailbox): with `mailbox: true` the dialog offers to connect a mailbox while none is linked. The server refuses, when it starts, a dialog the app does not export, a function it does not have and a slot that reads what is not there. In `/api/meta`, a user who may not call a flow's functions or does not get its dialogs does not get the flow.

### Step-up

A call to a function that needs a [recent strong sign-in](/guides/api-functions/#recent-strong-sign-in), which the server refuses with `strong-sign-in-required`, asks the person to confirm it's them in the open dialog, with a passkey, their authenticator app's code or an emailed code, whichever their account has, and the dialog's button waits. Once they did, the dialog runs its calls again. The server alone decides: the flow names no step for it, so a function that starts asking for it needs no change to its flows. <gap>A call before a flow's first dialog, or of a flow without one, cannot ask the person to confirm it's them because a step-up outside a dialog is not implemented; its refusal shows as a failing action's does, so put such a call after a dialog.</gap>

A flow of a resource the app draws from a [source](/reference/remote-resources/) runs on the source: its dialogs come from the source's `/meta`, and its function reads and calls go to the source's API. Its dialogs read only the source's texts, so a key the app has too shows the source's text there and the app's on the app's own pages. A link in them to a resource the app does not draw from that source, or to a page, looks like any link, and pressing it shows the error `This resource is not available on the remote server.` instead of opening the app's own.

<gap>A flow that opens a dialog cannot run on a list's selected rows or from a list's row menu because running one dialog for several records is not implemented; its record page and an `<Action>` on one record run it.</gap>

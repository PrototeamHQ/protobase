---
title: Precise re-rendering with Protobase Blocks
description: What the @ names in a block's conditions and slots read, and how a change of that state draws again only the blocks that name it.
---

The blocks of a page, a dialog or a form read the state Protobase holds by name, in their `when` conditions and their `{{…}}` slots: whether a form is valid, whether an action runs, what a read answered. Each block gets precise re-rendering for free. Its `@` names are known once its layout is parsed, so it subscribes once, to exactly those values, and a change of that state draws again only the blocks that name it. Several changes made together draw it once.

## Before and after

A button held until its form is filled, which says **Adding…** while it sends:

```tsx
<Form
  call="add-user"
  submit={[{ when: '@form.sending', text: 'Adding…' }, { text: 'Add user' }]}
  submitDisabled="NOT @form.filled"
>
  <Input name="email" label="Email" type="email" required />
</Form>
```

The same written by hand in React takes a store with selectors and memoised children, or every key typed draws the whole form again:

```tsx
const AddUser = () => {
  const store = useFormStore()
  // Each selector re-renders its reader only when its own value changes
  const filled = useStore(store, (form) => form.values.email !== '')
  const sending = useStore(store, (form) => form.sending)
  return (
    <form onSubmit={store.submit}>
      <EmailInput store={store} />
      <button disabled={!filled}>{sending ? 'Adding…' : 'Add user'}</button>
    </form>
  )
}
const EmailInput = memo(({ store }) => { /* reads its own value through another selector */ })
```

The block does this by itself. The button reads `@form.filled` and `@form.sending`, and a change of either draws again only the blocks that name it.

## How it stays precise

- A block's names are the `@` paths in its props, its children's text and its conditions, read once when the layout loads.
- Each owner of state keeps a small store outside React: a form its own state, a page its actions' runs and its reads. A block subscribes to just the stores that hold one of its names.
- Its snapshot is the list of the values it picked. A change that leaves each of them the same, by `Object.is`, keeps the snapshot it had, so React draws nothing.
- React batches the changes of one event, so a block that names several values that change together draws once.
- A form's answers, `@form.<input>` and `@data.<name>`, are read from the form itself, not from a store, so an answer that changes draws every block of the form again. The state in the table below, the form's own included, draws only the blocks that name it.

## Names are checked at startup

The server checks every `@` name as it starts, against the app's own inputs, actions and reads, and suggests the name it most likely meant:

- `NOT @form.filed` fails: `no input of the form is named "filed"; did you mean filled?`
- `{{@read.device.loading}}` fails while the page reads no `FunctionData name="device"`.
- `@read.devices.rows` fails: a read's rows are `@read.devices.value.<list>`.
- An input named after the form's own state, such as `valid`, fails.

## The scope

| Name | What it holds |
| --- | --- |
| `name`, `../name`, `this.name`, `@root.name` | A field of the record or row around the block, or of the page's own record. See [Paths and scopes](/reference/layouts/#paths-and-scopes). |
| `@index`, `@first`, `@last` | The row's place in its list. |
| `@params.<name>` | A parameter of the page's address, or a `local` `SelectInput`'s choice. |
| `@user.id`, `@user.roles`, `@user.organization_id`, `@session.<fact>` | What the session says of the reader. Conditions only. |
| `@now.<format>`, `@local.<format>.<field>` | The moment, or a date or timestamp field, in the reader's time zone. Slots only. |
| `@form.<input>` | The answer an input of the form around it holds. |
| `@form.filled` | Every required input it shows holds an answer. |
| `@form.answered` | Every input it shows holds an answer, required or not, with no required mark on any. |
| `@form.has.<input>` | That input holds an answer: a [secret](/reference/dialogs/#secrets)'s too, never what it holds. |
| `@form.ok.<input>` | That input passes its own checks, such as Save held while the host is blank, with a sender address left to the browser's check. |
| `@form.valid` | Every input it shows passes its checks, and no read or `validate` problem is open. |
| `@form.dirty` | An answer differs from the one it started with. |
| `@form.sending` | Its calls run. |
| `@form.failed` | Its last send failed, until an answer changes. |
| `@form.sent` | Its last send succeeded, until an answer changes. |
| `@form.error` | The words of a refusal that names no input, such as why a plan change was turned down. |
| `@form.errors.<input>` | The problem shown under that input, as text. |
| `@data.<name>` | What a named read, or one of a flow's named calls, answered. |
| `@read.<name>.loading` | The page's `FunctionData name="<name>"` reads for the first time. |
| `@read.<name>` of a `Connect` | How its connecting goes: `loading` while it asks for the site's address, `failed` and `error` once it was refused, such as `NOT @read.repo.failed` around notes its refusal takes the place of. |
| `@read.<name>.refreshing` | It reads again, showing what it read before meanwhile. |
| `@read.<name>.failed`, `@read.<name>.error` | Its last read failed, and the refusal's words. |
| `@read.<name>.value.<path>` | What it answered, such as `@read.devices.value.rows`. |
| `@action.<name>.running` | The page's `Action name="<name>"` runs. |
| `@action.<name>.failed`, `@action.<name>.error` | Its last run failed, and the failure's words. |
| `@action.<name>.ran` | It succeeded since the page opened. |
| `@action.<name>.answer.<call>` | What a named call of its flow answered last, such as `@action.merge.answer.merge.number`. |
| `@reveal.<name>.shown` | The page's `Reveal` of the field or reveal `<name>` shows its secret. |
| `@open.<name>` | The page's `Open name="<name>"` was pressed and no `Close` of that name since, nor a `Form` that `closes` it was sent. |
| `@dialog.open` | A dialog is open over the page. |
| `@theme.dark` | The app is drawn dark. |

`@form` reads the form around the block: a dialog's, a page's `Form`'s, an `Action`'s dialog of inputs, a create page's, or a record page's while its record is edited, where `@form.sent` is a save that went through. `@action` and `@read` read the page around the block and the dialogs it opens. A dialog's own conditions may name the page's actions.

## Comparing two paths

The right side of a comparison may be any `@` path too, checked at startup as the left is, such as `id = @root.workspace_id` to pick the page record's row out of a shared read, or `@form.to != @form.from`. A text value is quoted, as `status = 'open'`, and where a field meets a path the field goes first, as `assignee_id = @user.id`: a bare word after a path on the left, as `@user.id = assignee_id`, stops startup. While the right side reads nothing, the comparison holds for nobody.

## Text that follows state

Every text a block shows, such as a `Page`'s or a `Card`'s `title`, an `Action`'s `label` or a list's `empty` line, may be lines, `[{ when, text }, …]`, of which it shows the first whose `when` holds, such as `label={[{ when: '@action.restore.running', text: 'Restoring' }, { text: 'Restore' }]}`. A line without `when` always holds, so it goes last as the default; the text form reads the line that holds on what it has. These take lines too:

| Block | Props |
| --- | --- |
| `Form` | `submit` lines, and `submitDisabled`, a condition that holds its button |
| `Dialog` | `submit` lines, `submitDisabled`, and `button`, a condition while which it has its button |
| `Action` | `submit` lines and `submitDisabled` for its dialog; `ran` lines for its success; `disable` entries whose `when` reads the scope, such as `{ when: '@action.merge.running', reason: 'Merging…' }` |
| `Answered` | `focus`, a condition |
| `Box` | `current`, a condition |
| `Progress` | `failed`, a condition that turns its bar red |
| `Input` | `help` lines, `value` lines that it shows and sends while one holds, and `disabled`, a condition |

```tsx
<Show when="@action.merge.running">Merging…</Show>
<Show when="@action.merge.failed">Not merged: {'{{@action.merge.error}}'}</Show>
```

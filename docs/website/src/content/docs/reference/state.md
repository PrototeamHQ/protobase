---
title: Precise re-rendering with Protobase Blocks
description: What the @ names in a block's conditions and slots read, and how each block draws again only when a value it names changes.
---

The blocks of a page or a dialog read the state Protobase holds by name, in their `when` conditions and their `{{…}}` slots: whether a form is filled, whether an action runs, whether a read is still loading. Each block gets precise re-rendering for free. Its `@` names are known once its layout is parsed, so it subscribes once, to exactly those values, and a change of that state draws again only the blocks that name it. Several changes made together draw it once.

## Before and after

A dialog that says what it still needs, and that it is busy while it sends:

```tsx
<Dialog title="Rename invoice">
  <Input name="reference" label="Reference" required />
  <Show when="@form.filled = false">A reference is needed to rename it.</Show>
  <Show when="@form.sending = true">Renaming…</Show>
</Dialog>
```

The same in a component of your own takes a store with selectors and memoised children, or every key typed draws the whole dialog again:

```tsx
const RenameInvoice = () => {
  const store = useFormStore()
  // Each selector re-renders its reader only when its own value changes
  const filled = useStore(store, (form) => form.values.reference !== '')
  const sending = useStore(store, (form) => form.sending)
  return (
    <form onSubmit={store.submit}>
      <ReferenceInput store={store} />
      {!filled && <p>A reference is needed to rename it.</p>}
      {sending && <p>Renaming…</p>}
    </form>
  )
}
const ReferenceInput = memo(({ store }) => { /* reads its own value through another selector */ })
```

The blocks do this by themselves. Each `Show` reads `@form.filled` or `@form.sending`, and a change of either draws again only the `Show` that names it.

## How it stays precise

- A block's names are the `@` paths in its props, its children's text and its conditions, read once when the layout loads.
- Each owner of state keeps a small store outside React: a dialog's form its own state, a page its actions' runs and its reads. A block subscribes to just the stores that hold one of its names.
- Its snapshot is the list of the values it picked. A change that leaves each of them the same, by `Object.is`, keeps the snapshot it had, so React draws nothing.
- React batches the changes of one event, so a block that names several values that change together draws once.
- A dialog's answers, `@form.<input>` and `@data.<name>`, are read from the dialog's form itself, not from a store, so an answer that changes draws every block of the dialog again. The state in the table below, the form's own included, draws only the blocks that name it.

## Names are checked at startup

The server checks every `@` name as it starts, against the app's own inputs and reads, and suggests the name it most likely meant:

- `@form.filed = true` fails: `no input of the dialog is named "filed"; did you mean filled?`
- `{{@read.device.loading}}` fails while the dialog reads no `FunctionData name="device"`.
- `@read.devices.rows` fails: a read's answer is `@read.devices.value.<path>`.
- An input named after the form's own state, such as `valid`, fails.

## The scope

| Name | What it holds |
| --- | --- |
| `name`, `../name`, `this.name`, `@root.name` | A field of the record or row around the block, or of the page's own record. See [Paths and scopes](/reference/layouts/#paths-and-scopes). |
| `@index`, `@first`, `@last` | The row's place in its list. |
| `@params.<name>` | A parameter of the page's address. |
| `@form.<input>` | The answer an input of the dialog holds. |
| `@form.filled` | Every required input it shows holds an answer. |
| `@form.answered` | Every input it shows holds an answer, required or not. |
| `@form.has.<input>` | That input holds an answer, never what it holds. |
| `@form.valid` | Every input it shows passes its checks, and no read problem is open. |
| `@form.dirty` | An answer differs from the one it started with. |
| `@form.sending` | Its calls run. |
| `@form.failed`, `@form.sent` | Its last send failed or went through, until an answer changes. |
| `@form.error` | The words of a refusal that names no input. |
| `@form.errors.<input>` | The problem shown under that input. |
| `@data.<name>` | What the dialog's `FunctionData name="<name>"` answered. |
| `@read.<name>.loading` | The `FunctionData name="<name>"` reads for the first time. |
| `@read.<name>.refreshing` | It reads again, showing what it read before meanwhile. |
| `@read.<name>.failed`, `@read.<name>.error` | Its last read failed, and the refusal's words. |
| `@read.<name>.value.<path>` | What it answered. |
| `@action.<name>.running` | The action `<name>` of the record runs. |
| `@action.<name>.failed`, `@action.<name>.error` | Its last run failed, and the failure's words. |
| `@action.<name>.ran` | It succeeded since the page opened. |
| `@dialog.open` | A dialog is open over the page. |
| `@theme.dark` | The app is drawn dark. |

`@form` reads the dialog around the block. `@action`, `@read` and `@dialog` read the page around the block and the dialogs it opens. A condition compares a state with a value, such as `@form.filled = false` or `@action.archive.running = true`.

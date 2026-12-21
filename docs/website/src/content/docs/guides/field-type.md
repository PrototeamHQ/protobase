---
title: Showing a field your own way
description: "Show and edit a field your own way everywhere the app shows it: a format, choices narrowed by the form, or a frame element as its editor."
---

An order's status moves through five values in turn: draft, confirmed, picking, shipped, delivered. The app shows it as a badge and edits it with a select. Rijnland's warehouse wants to see at a glance how far along an order is, and to pick a carrier from those that ship to the order's country. Each is config the server checks as it starts, with no code in the browser. This guide shows the three kinds, from the lightest.

## 1. A format

The view's field hints say how the value shows everywhere: the list's cells, cards, the record page and its text form.

```ts
.fields((r) => ({
  status: r.status.format('badge').valueColors({ delivered: 'green', shipped: 'blue' }),
  packing_ms: r.packing_ms.format('duration'),
  fragile: r.fragile.format('icon', { icon: 'circle-help', label: 'Handle with care' }),
}))
```

[Names and columns](/reference/ui-config/#names-and-columns) lists the formats. A format the field's type cannot take stops the server at startup.

## 2. Choices narrowed by the form

A relation's picker can offer only the records a filter over the form matches, in an order of your choice:

```ts
.fields((r) => ({
  carrier_id: r.carrier_id.choices({ filter: "country = '{{@form.country}}' AND active = true", orderBy: 'name asc' }),
}))
```

See [Relation choices](/reference/ui-config/#relation-choices).

## 3. A frame element as the editor

A genuinely new editor, such as a seat map, is a [frame element](/reference/frames/) with `needs: 'form'`: the app's bundle drawn in a sandboxed frame, which gets the field's value and sets it over the frame protocol, while the record page keeps the draft, Save and the navigation guard. Its `fallback` draws where the frame does not, such as on a watch or in the text form.

## 4. What the app checks

The server stops at startup on a format a field's type does not take, a choice filter that names what the form does not have, a `.widget(name)` that is no built-in field type, such as `json` or `members`, and a frame element whose reads or actions do not fit.

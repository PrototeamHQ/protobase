---
title: A custom record card
description: Draw each card of a cards display from blocks of your own, with its title, its total and customer, and a button.
---

A list can show its records as [cards](/reference/ui-config/#list-displays) beside its table: a title, a subtitle, a badge and a few small fields. Rijnland's sales team wants order cards that lead with the total and the customer, the way they talk about orders, with a button to mark one paid. That is a card tree: the list page still loads the orders, filters, sorts and links each card to its order; the tree only says what is inside a card. This guide adds one to the ERP example (`tests/apps/erp`).

## 1. The card

A card's tree is made of the [card blocks](/reference/blocks/#card-blocks), the built-in card's parts, and the plain blocks, reading the card's record as `@root`:

```tsx
/** @jsxImportSource @protobase/layout */
import { Action, CardTitle, Column, Field, NumberField, Row, Show, Text } from '@protobase/layout'

export const orderCard = (
  <Column>
    <Row className="items-baseline justify-between gap-2">
      <CardTitle source="number" badge="status" />
      <NumberField source="total" className="font-semibold tabular-nums" />
    </Row>
    <Field source="company_id" label={false} />
    <Show when="paid = false">
      <Action name="markPaid" />
    </Show>
  </Column>
)
```

The root `Column` is the card itself, its children one under the other. Its classes, like every tree's, are those of the shell's stylesheet (see [App pieces](/reference/custom-components/#the-look)).

## 2. Use it in the view

The ERP's orders come from the [orders module](/modules/#contacts-products-and-financials), so copy its source into the app first: `bun run protobase module eject @protobase/modules/orders` writes it to `modules/@protobase/modules/orders/`. Then give its view a [cards display](/reference/ui-config/#list-displays) in `config/orders/ui.ts`:

```ts
d.cards({ title: r.number, badge: r.status }, { card: orderCard })
```

The server checks the tree as it starts, against the orders' fields and the view's actions, and serves it in `/api/meta` without what a caller cannot read. The card's fields load with the list's one read; a card's lists and counts read once per page of cards (see [Card trees](/reference/ui-config/#card-trees)).

## 3. What the card keeps

The whole card stays one link to its order, its `CardTitle` stretched over it, while its `Action` and a relation's `Field` take their own press. Without `card`, the display draws the default card tree of its slots, which `defaultCardTree(slots)` from `@protobase/layout` gives, to start your own from.

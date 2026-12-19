---
title: A create page of your own
description: Replace a resource's create form with a form of the app's own, its questions in sections and parts that show only for some answers, and let the server plan what the answers ask for.
---

Pip's bike shop books repairs at the desk, and a booking is more than a row: the workshop wants to know what the bike needs, in words a customer understands, and the shop plans the job from the answers. This guide gives the repairs a form of their own for that, opened by **New** on their list, and has the server plan each job as the repair is created. It uses the bike shop of the [first guide](/guides/table-to-admin/).

## 1. The form

A resource's create form is a tree of [form blocks](/reference/blocks/#forms), which the view names with `.createPage(...)`. Its fields come with their field types' own editors, so an enum shows as its choices:

```tsx
// config/repairs/ui.tsx
/** @jsxImportSource @protobase/layout */
import { CreatePage, FieldInput, Section, Show } from '@protobase/layout'

export const repairsView = view<typeof repairs>('repairs')
  // ...
  .fields((r) => ({
    kind: r.kind.valueLabels({ service: 'Service', flat: 'Flat tyre', other: 'Something else' }),
  }))
  .createPage(
    <CreatePage title="Book a repair" submit="Book repair">
      <Section title="The bike">
        <FieldInput source="bike" help="Make and model, as on the frame." />
        <FieldInput source="kind" label="What it needs" />
      </Section>
      <Show when="@form.kind = 'other'">
        <Section title="What is wrong" columns={1}>
          <FieldInput source="notes" help="In the customer's words." />
        </Section>
      </Show>
    </CreatePage>,
  )
```

**New** on the repairs list now opens this form at `/repairs/new`, and so does every link to a new repair, such as one on a customer's page with `values: { customer_id: '{{id}}' }`, which fills its fields. The section about what is wrong shows the moment someone picks **Something else**: `@form.kind` reads what the form holds as it changes.

## 2. Plan the job on the server

The answers are the record's fields, so the repair is created through the resource's API, under its access rules. The time the workshop plans is a field only the server writes, made with [`.prepare()`](/reference/data-config/#preparing-a-record) as the repair is created:

```ts
// config/repairs/data.ts
const minutes = { service: 90, flat: 20, other: 30 }

export const repairs = resource('repairs')
  // ...
  .fields({
    // ...
    planned_minutes: f.integer().readOnly(),
  })
  .prepare((values, { operation }) => (operation === 'create' ? { ...values, planned_minutes: minutes[values.kind] } : values))
```

A request that sends `planned_minutes` itself is refused as read-only, so the plan is always the server's.

## 3. What the server checks

The server stops at startup on a tree that is no `CreatePage`, a `FieldInput` of a field a new record cannot take, such as `planned_minutes`, a field asked twice, or a condition over a field the form does not ask for. Someone who may not create repairs gets no **New**, and `/repairs/new` tells them they cannot create repairs.

[Create forms as trees](/reference/ui-config/#create-forms-as-trees) has the details, with steps, defaults from an API function, and fields filled from a file or another site.

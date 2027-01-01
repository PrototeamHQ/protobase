/** @jsxImportSource @protobase/layout */
import { FieldInput, Section, Show, Text } from '@protobase/layout'
import { formTemplate } from '@protobase/schema'
import type { contactRequests } from './contact'

// The same request, laid out: how to reach the sender side by side, one under another on a phone, and what is broken only for a repair.
export const repair = formTemplate<typeof contactRequests>('repair', {
  target: { resource: 'contact_requests' },
  access: 'public',
  title: 'Book a repair',
  layout: (
    <>
      <Section title="How can we reach you?">
        <FieldInput source="name" />
        <FieldInput source="email" />
      </Section>
      <FieldInput source="topic" />
      <Show when="@form.topic = 'repair'">
        <Text className="text-muted-foreground">Say what is broken and since when.</Text>
      </Show>
      <FieldInput source="message" />
    </>
  ),
  thanks: 'Thanks, we will call you to plan it.',
})

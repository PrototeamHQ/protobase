import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Box, FieldItems, FunctionData, Page, RecordRepeater, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Boxes marked current and read as one line', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The plans as tiles, the app's own marked current; the card on file drawn as several texts, read out as one line
const plans = page(
  'plans',
  Page({
    title: 'Plans',
    children: FunctionData({
      name: 'billing',
      function: 'billing',
      children: [
        FieldItems({ source: 'plans', children: RecordRepeater({ children: Box({ className: 'rounded border p-3 aria-[current]:ring-2', current: 'own', children: Text({ children: '{{name}}' }) }) }) }),
        Box({ className: 'rounded bg-muted p-3', label: '{{card.brand}} ending in {{card.last4}}, expires {{card.expires}}', children: [Text({ children: '•••• {{card.last4}}' }), Text({ children: '{{card.expires}}' })] }),
        // A note in its own words, with what it means on hover
        Box({ className: 'rounded border px-2 py-1 text-xs', note: true, label: 'Test payments', title: 'No card is charged while {{current}} pays in test mode', children: Text({ as: 'span', children: 'Test mode' }) }),
      ],
    }),
  }),
).toModel()

const Plans = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...plans, reads: compileReadPlan(plans.tree, { models: {} }).plan }] }).client
    const invoke = async () => ({ current: 'pro', plans: [{ id: 'starter', name: 'Starter', own: false }, { id: 'pro', name: 'Pro', own: true }], card: { brand: 'Visa', last4: '4242', expires: '12/2030' } })
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/plans" />
    </div>
  )
}

export const Current: StoryObj = {
  name: 'The app’s plan marked current, the card read as its line (checks)',
  render: () => <Plans />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Pro')).toBeVisible())
    expect(canvas.getByText('Pro').closest('[aria-current]')).toHaveAttribute('aria-current', 'true')
    expect(canvas.getByText('Starter').closest('[aria-current]')).toBeNull()
    expect(canvas.getByRole('img', { name: 'Visa ending in 4242, expires 12/2030' })).toBeVisible()
    // A note keeps its own text, named by its label, its tooltip filled
    const note = canvas.getByRole('note', { name: 'Test payments' })
    expect(within(note).getByText('Test mode')).toBeVisible()
    expect(note).toHaveAttribute('title', 'No card is charged while pro pays in test mode')
  },
}

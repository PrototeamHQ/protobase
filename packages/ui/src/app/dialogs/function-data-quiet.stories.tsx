import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { FunctionData, Page, Show, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A read that shows nothing first', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The billing page draws nothing while its plan first reads, then the whole card at once; its note waits on the read too
const billing = page(
  'billing',
  Page({
    title: 'Billing',
    children: [
      FunctionData({ name: 'plan', function: 'plan', loading: false, children: Text({ children: 'Plan: {{name}}' }) }),
      Show({ when: 'NOT @read.plan.loading', children: Text({ children: 'Prices exclude VAT.' }) }),
    ],
  }),
).toModel()

let answer: () => void = () => {}

const Billing = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...billing, reads: compileReadPlan(billing.tree, { models: {} }).plan }] }).client
    const invoke = () => new Promise((done) => (answer = () => done({ name: 'Pro' })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/billing" />
    </div>
  )
}

export const Quiet: StoryObj = {
  name: 'Nothing, then the whole answer at once (checks)',
  render: () => <Billing />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByRole('heading', { name: 'Billing' })).toBeVisible())
    expect(canvas.queryByRole('status')).toBeNull()
    expect(canvasElement.querySelector('main .animate-spin')).toBeNull()
    expect(canvas.queryByText('Prices exclude VAT.')).toBeNull()
    answer()
    await waitFor(() => expect(canvas.getByText('Plan: Pro')).toBeVisible())
    expect(canvas.getByText('Prices exclude VAT.')).toBeVisible()
  },
}

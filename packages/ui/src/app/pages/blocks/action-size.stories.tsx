import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, FieldItems, FunctionData, Page, RecordRepeater, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Action sizes', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Each route's Approve is full size; the page's own Approve all keeps the small default
const approvals = page(
  'approvals',
  Page({
    title: 'Approvals',
    children: [Action({ name: 'approve', label: 'Approve all' }), FunctionData({ name: 'network', function: 'network-routes', children: FieldItems({ source: 'routes', children: RecordRepeater({ children: Action({ name: 'approve', label: 'Approve route {{subnet}}', size: 'md' }) }) }) })],
  }),
  { actions: (a) => [a.flow('approve', { label: 'Approve', steps: [{ call: 'approve-route', body: { id: '{{id}}' } }] })] },
).toModel()

const Approvals = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...approvals, reads: compileReadPlan(approvals.tree, { models: {} }).plan }] }).client
    const invoke = async (name: string) => (name === 'network-routes' ? { routes: [{ id: 'r1', subnet: '10.0.0.0/24' }, { id: 'r2', subnet: '10.1.0.0/16' }] } : { ok: true })
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/approvals" />
    </div>
  )
}

export const Sizes: StoryObj = {
  name: 'Full size where it says so, small by default (checks)',
  render: () => <Approvals />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('button', { name: 'Approve route 10.0.0.0/24' })).toHaveClass('h-8')
    expect(canvas.getByRole('button', { name: 'Approve all' })).toHaveClass('h-7')
  },
}

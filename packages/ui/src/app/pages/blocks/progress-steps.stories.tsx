import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { FunctionData, Page, ProgressSteps, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Steps of a piece of work', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A promotion's steps, from its function: done, running, failed and waiting
const promotion = page(
  'promotion',
  Page({ title: 'Promotion', children: FunctionData({ name: 'promotion', function: 'promotion', children: ProgressSteps({ source: 'steps', label: 'name', state: 'status' }) }) }),
).toModel()

const Promotion = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...promotion, reads: compileReadPlan(promotion.tree, { models: {} }).plan }] }).client
    const invoke = async () => ({ steps: [{ name: 'Merge the pull request', status: 'done' }, { name: 'Build', status: 'running' }, { name: 'Migrate', status: 'failed' }, { name: 'Switch traffic', status: 'queued' }] })
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/promotion" />
    </div>
  )
}

export const Steps: StoryObj = {
  name: 'Each step and how far it is, in a live region (checks)',
  render: () => <Promotion />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Merge the pull request')).toBeVisible())
    const items = canvas.getAllByRole('listitem')
    expect(items.map((item) => item.dataset.state)).toEqual(['done', 'running', 'failed', 'pending'])
    expect(items.map((item) => item.textContent)).toEqual(['Merge the pull request, done', 'Build, running', 'Migrate, failed', 'Switch traffic, waiting'])
    expect(items[0]!.closest('[aria-live="polite"]')).not.toBeNull()
  },
}

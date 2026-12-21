import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Field, Page, RecordCard, compileReadPlan, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A workspace card: its status in words, as a sentence writes it, rather than its badge as the list shows it

const meta = { title: 'Composed pages/An enum as words', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const workspaces = resource('workspaces').table('workspaces').fields({ id: f.integer().readOnly().filterable(), name: f.text(), status: f.enum(['active', 'on_hold']), plan: f.enum(['free', 'team']) }).primaryKey((r) => r.id)
const workspacesView = view<typeof workspaces>('workspaces').fields((r) => ({ status: r.status.format('badge').valueLabels({ active: 'Active', on_hold: 'On hold' }), plan: r.plan.valueLabels({ free: 'Free', team: 'Team plan' }) }))
const activity = page(
  'activity',
  Page({ title: 'Activity', children: RecordCard({ resource: 'workspaces', recordKey: '1', children: [Field({ source: 'status' }), Field({ source: 'status', label: 'Status in words', format: 'text' }), Field({ source: 'plan', format: 'text' })] }) }),
).toModel()
const models = { workspaces: workspaces.toModel() }

const Activity = () => {
  const [client] = useState(() => fakeApi({ resources: [workspaces.toModel()], views: [workspacesView.toModel()], rows: { workspaces: [{ id: 1, name: 'Acme', status: 'on_hold', plan: 'team' }] }, pages: [{ ...activity, reads: compileReadPlan(activity.tree, { models }).plan }] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/activity" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'An enum as capitalised words in place of its badge (checks)',
  render: () => <Activity />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const words = (await canvas.findByText('Status in words')).nextElementSibling as HTMLElement
    expect(words).toHaveTextContent(/^On hold$/)
    expect(words.querySelector('[data-tone], .rounded-full')).toBeNull()
    // Its label when the view gives one
    expect(canvas.getByText('Team plan')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'An enum as capitalised words on a phone', tags: ['play', 'phone'] }

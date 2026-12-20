import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Page, Progress, RecordCard, compileReadPlan, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A move's progress: its phase shows over the bar, and the bar itself is named Move progress for a screen reader

const meta = { title: 'Composed pages/A progress bar named apart from its label', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const moves = resource('moves').table('moves').fields({ id: f.integer().readOnly().filterable(), phase: f.text(), percent: f.integer() }).primaryKey((r) => r.id)
const progress = page('move', Page({ title: 'Move', children: RecordCard({ resource: 'moves', recordKey: '1', children: Progress({ value: 'percent', label: '{{phase}}', barLabel: 'Move progress', show: 'percent' }) }) })).toModel()

const Move = () => {
  const [client] = useState(() => fakeApi({ resources: [moves.toModel()], views: [view<typeof moves>('moves').toModel()], rows: { moves: [{ id: 1, phase: 'Copying the database', percent: 81 }] }, pages: [{ ...progress, reads: compileReadPlan(progress.tree, { models: { moves: moves.toModel() } }).plan }] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/move" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'The phase shows over the bar, which a screen reader hears as Move progress (checks)',
  render: () => <Move />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const bar = await canvas.findByRole('progressbar', { name: 'Move progress' })
    expect(bar).toHaveAttribute('aria-valuetext', '81%')
    expect(canvas.getByText('Copying the database')).toBeVisible()
    expect(canvas.queryByText('Move progress')).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A progress bar named apart from its label on a phone', tags: ['play', 'phone'] }

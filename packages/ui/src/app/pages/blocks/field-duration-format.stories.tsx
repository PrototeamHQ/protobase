import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Field, Page, RecordCard, compileReadPlan, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A move's progress: how long it paused between steps, held in milliseconds, read as a person says it

const meta = { title: 'Composed pages/A span of time in words', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const moves = resource('moves').table('moves').fields({ id: f.integer().readOnly().filterable(), paused_ms: f.integer(), took_ms: f.integer() }).primaryKey((r) => r.id)
const movesView = view<typeof moves>('moves').fields((r) => ({ paused_ms: r.paused_ms.label('Paused').prefix('for ').format('duration'), took_ms: r.took_ms.label('Took').format('duration') }))
const progress = page('move', Page({ title: 'Move', children: RecordCard({ resource: 'moves', recordKey: '1', children: [Field({ source: 'paused_ms' }), Field({ source: 'took_ms' })] }) })).toModel()

const Move = () => {
  const [client] = useState(() => fakeApi({ resources: [moves.toModel()], views: [movesView.toModel()], rows: { moves: [{ id: 1, paused_ms: 1800, took_ms: 125000 }] }, pages: [{ ...progress, reads: compileReadPlan(progress.tree, { models: { moves: moves.toModel() } }).plan }] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/move" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'Milliseconds read as a span of time, after the prefix (checks)',
  render: () => <Move />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('for 1.8 s')).toBeVisible()
    expect(canvas.getByText('2 min 5 s')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'Milliseconds read as a span of time on a phone', tags: ['play', 'phone'] }

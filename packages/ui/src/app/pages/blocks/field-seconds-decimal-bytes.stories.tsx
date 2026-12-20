import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Field, NumberField, Page, RecordCard, Text, compileReadPlan, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A move's progress: a pause in seconds alone, and how far it is behind in decimal units, as a network transfer is counted

const meta = { title: 'Composed pages/Seconds and decimal sizes', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const moves = resource('moves').table('moves').fields({ id: f.integer().readOnly().filterable(), paused_ms: f.integer(), lag_bytes: f.bigint() }).primaryKey((r) => r.id)
const movesView = view<typeof moves>('moves').fields((r) => ({ paused_ms: r.paused_ms.label('Saving paused').prefix('for ').format('seconds'), lag_bytes: r.lag_bytes.label('Behind the source by').format('decimal-bytes') }))
const progress = page('move', Page({ title: 'Move', children: RecordCard({ resource: 'moves', recordKey: '1', children: [Field({ source: 'paused_ms' }), Field({ source: 'lag_bytes' }), Field({ source: 'lag_bytes', label: 'In binary units', format: 'bytes' }), Text({ children: ['Saving paused for ', NumberField({ source: 'paused_ms', format: 'seconds' })] })] }) })).toModel()

const Move = () => {
  const [client] = useState(() => fakeApi({ resources: [moves.toModel()], views: [movesView.toModel()], rows: { moves: [{ id: 1, paused_ms: 125000, lag_bytes: '12300000' }] }, pages: [{ ...progress, reads: compileReadPlan(progress.tree, { models: { moves: moves.toModel() } }).plan }] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/move" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'Milliseconds read in seconds, and bytes in decimal units (checks)',
  render: () => <Move />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('for 125.0 s')).toBeVisible()
    expect(canvas.getByText('12 MB')).toBeVisible()
    // The block's own format over the view's
    expect(canvas.getByText('12 MiB')).toBeVisible()
    // One sentence, the number written in seconds inside it
    expect(canvas.getByText((_, element) => element?.tagName === 'P' && element.textContent === 'Saving paused for 125.0 s')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'Milliseconds read in seconds, and bytes in decimal units, on a phone', tags: ['play', 'phone'] }

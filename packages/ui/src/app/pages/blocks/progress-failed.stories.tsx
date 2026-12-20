import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Page, Progress, RecordCard, compileReadPlan, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// Two moves of an app to another server: one on its way, one that failed, whose bar turns red where it stopped

const meta = { title: 'Composed pages/A progress bar that failed', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const moves = resource('moves').table('moves').fields({ id: f.integer().readOnly().filterable(), name: f.text(), done: f.integer(), total: f.integer(), state: f.enum(['moving', 'failed']) }).primaryKey((r) => r.id)
const bar = (key: string) => RecordCard({ resource: 'moves', recordKey: key, children: Progress({ value: 'done', max: 'total', label: '{{name}}', failed: "state = 'failed'", ...(key === '2' && { show: 'percent' as const }) }) })
const progress = page('moves', Page({ title: 'Moves', children: [bar('1'), bar('2')] })).toModel()

const Moves = () => {
  const [client] = useState(() => fakeApi({ resources: [moves.toModel()], views: [view<typeof moves>('moves').toModel()], rows: { moves: [{ id: 1, name: 'Shop', done: 3, total: 10, state: 'moving' }, { id: 2, name: 'Blog', done: 6, total: 10, state: 'failed' }] }, pages: [{ ...progress, reads: compileReadPlan(progress.tree, { models: { moves: moves.toModel() } }).plan }] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/moves" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'A failed move’s bar is red where it stopped (checks)',
  render: () => <Moves />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const failed = await canvas.findByRole('progressbar', { name: 'Blog' })
    const moving = canvas.getByRole('progressbar', { name: 'Shop' })
    expect(failed.firstElementChild).toHaveAttribute('data-failed', 'true')
    expect(failed.firstElementChild!.className).toMatch(/bg-danger/)
    expect(moving.firstElementChild).not.toHaveAttribute('data-failed')
    expect(moving.firstElementChild!.className).toMatch(/bg-primary/)
    // One that shows its share reads 60% to the eye and to a screen reader, the other 3 / 10
    expect(failed).toHaveAttribute('aria-valuetext', '60%')
    expect(canvas.getByText('60%')).toBeVisible()
    expect(moving).toHaveAttribute('aria-valuetext', '3 / 10')
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A failed move’s bar on a phone', tags: ['play', 'phone'] }

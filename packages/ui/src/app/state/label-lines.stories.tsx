import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Card, Page, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Labels that follow state', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A backup's Restore says Restoring while it runs, and the card's title says so too
const backups = page(
  'backups',
  Page({
    title: 'Backups',
    children: Card({
      title: [{ when: '@action.restore.running', text: 'Latest backup, restoring' }, { text: 'Latest backup' }],
      children: Action({ name: 'restore', spinner: false, label: [{ when: '@action.restore.running', text: 'Restoring' }, { text: 'Restore' }] }),
    }),
  }),
  { actions: (a) => [a.flow('restore', { label: 'Restore', quiet: true, steps: [{ call: 'restore' }] })] },
).toModel()

let release: () => void = () => {}

const Backups = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...backups, reads: compileReadPlan(backups.tree, { models: {} }).plan }] }).client
    const invoke = () => new Promise((done) => (release = () => done({ ok: true })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/backups" />
    </div>
  )
}

export const Follows: StoryObj = {
  name: 'A button and a title worded by a run (checks)',
  render: () => <Backups />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Restoring' })).toBeDisabled())
    expect(canvas.getByText('Latest backup, restoring')).toBeVisible()
    release()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Restore' })).toBeEnabled())
    expect(canvas.getByText('Latest backup')).toBeVisible()
  },
}

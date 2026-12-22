import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, FunctionData, Page, Show, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Blocks reading state', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A promotion page whose lines follow its read and its action: what reads, what runs, and what the run answered
const promote = page(
  'promote',
  Page({
    title: 'Promote',
    children: [
      FunctionData({ name: 'checks', function: 'checks', children: Text({ children: 'Checks: {{state}}' }) }),
      Show({ when: '@read.checks.loading', children: Text({ children: 'Reading the checks…' }) }),
      Action({ name: 'merge', spinner: false }),
      Show({ when: '@action.merge.running', children: Text({ children: 'Merging…' }) }),
      Show({ when: '@action.merge.ran', children: Text({ children: 'Merged #{{@action.merge.answer.merge.number}}' }) }),
      Show({ when: '@action.merge.failed', children: Text({ children: 'Not merged: {{@action.merge.error}}' }) }),
    ],
  }),
  { actions: (a) => [a.flow('merge', { label: 'Merge', quiet: true, steps: [{ call: 'merge', name: 'merge' }] })] },
).toModel()

let readChecks: () => void = () => {}
let merge: (ok: boolean) => void = () => {}

const Promote = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...promote, reads: compileReadPlan(promote.tree, { models: {} }).plan }] }).client
    const invoke = (name: string) =>
      name === 'checks'
        ? new Promise((done) => (readChecks = () => done({ state: 'green' })))
        : new Promise((done, fail) => (merge = (ok) => (ok ? done({ number: 42 }) : fail(new Error('The checks are red')))))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/promote" />
    </div>
  )
}

export const Follows: StoryObj = {
  name: 'Lines follow a read and an action (checks)',
  render: () => <Promote />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Reading the checks…')).toBeVisible())
    readChecks()
    await waitFor(() => expect(canvas.getByText('Checks: green')).toBeVisible())
    await waitFor(() => expect(canvas.queryByText('Reading the checks…')).toBeNull())
    await userEvent.click(canvas.getByRole('button', { name: 'Merge' }))
    await waitFor(() => expect(canvas.getByText('Merging…')).toBeVisible())
    merge(false)
    await waitFor(() => expect(canvas.getByText('Not merged: The checks are red')).toBeVisible())
    expect(canvas.queryByText('Merging…')).toBeNull()
    // The page reads its checks again after the run, and the button waits for them, though the run's own lines do not
    expect(canvas.getByRole('button', { name: 'Merge' })).toBeDisabled()
    readChecks()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Merge' })).toBeEnabled())
    await userEvent.click(canvas.getByRole('button', { name: 'Merge' }))
    merge(true)
    await waitFor(() => expect(canvas.getByText('Merged #42')).toBeVisible())
    expect(canvas.queryByText(/Not merged/)).toBeNull()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, ActionGroup, Page, Row, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Actions held with no spinner', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Promote is only held while its call runs; Retry keeps the spinner of the default
const promote = page(
  'promote',
  Page({ title: 'Promote', children: Row({ children: [Action({ name: 'promote', spinner: false, variant: 'primary' }), Action({ name: 'retry' }), ActionGroup({ hold: 'none', children: Action({ name: 'try_again', pressable: true }) })] }) }),
  {
    actions: (a) => [
      a.flow('promote', { label: 'Promote to production', quiet: true, steps: [{ call: 'promote' }] }),
      a.flow('retry', { label: 'Retry', quiet: true, steps: [{ call: 'promote' }] }),
      a.flow('try_again', { label: 'Try again', quiet: true, steps: [{ call: 'promote' }] }),
    ],
  },
).toModel()

let release: () => void = () => {}
let calls = 0

const Promote = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...promote, reads: compileReadPlan(promote.tree, { models: {} }).plan }] }).client
    const invoke = () => {
      calls += 1
      return new Promise((done) => (release = () => done({ ok: true })))
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/promote" />
    </div>
  )
}

export const Held: StoryObj = {
  name: 'Held while it runs, with no spinner (checks)',
  render: () => <Promote />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Promote to production' })
    await userEvent.click(button)
    await waitFor(() => expect(button).toBeDisabled())
    expect(button.querySelector('.animate-spin')).toBeNull()
    expect(button).not.toHaveAttribute('aria-busy')
    release()
    await waitFor(() => expect(button).toBeEnabled())
    const retry = canvas.getByRole('button', { name: 'Retry' })
    await userEvent.click(retry)
    await waitFor(() => expect(retry.querySelector('.animate-spin')).not.toBeNull())
    release()
    await waitFor(() => expect(retry).toBeEnabled())
  },
}

export const Pressable: StoryObj = {
  name: 'Pressable while it runs, as a Try again (checks)',
  render: () => <Promote />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Try again' })
    calls = 0
    await userEvent.click(button)
    await waitFor(() => expect(calls).toBe(1))
    // It says nothing new while it runs, and stays pressable
    expect(button).not.toHaveAttribute('aria-busy')
    expect(button).toBeEnabled()
    // Pressed again before its call answers, it calls again
    await userEvent.click(button)
    await waitFor(() => expect(calls).toBe(2))
    release()
  },
}

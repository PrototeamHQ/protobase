import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { FunctionData, Page, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A page of an app's login: its read says "Loading…" in its own words while it reads, and a login link the server
// refuses says only what the server said, in a red line

const meta = { title: 'Composed pages/A read in its own words', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const login = page(
  'network-login',
  Page({
    title: 'Add a device',
    children: [
      FunctionData({ name: 'device', function: 'login-device', loading: 'Loading…', failure: 'line', children: Text({ children: 'Adding {{name}}' }) }),
      FunctionData({ name: 'expired', function: 'expired-login', loading: 'Loading…', failure: 'line', children: Text({ children: 'Never drawn' }) }),
    ],
  }),
)

/** Lets the story's first read answer when the play says so. */
let answer: () => void = () => undefined

const Console = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [login.toModel()], rows: { notes: [] } }).client
    const invoke = (name: string) =>
      name === 'expired-login'
        ? Promise.reject(new ApiError({ type: 'about:blank', title: 'Gone', status: 410, detail: 'This login link has expired.' }))
        : new Promise((resolve) => (answer = () => resolve({ name: 'laptop' })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/network-login" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A read says Loading in its own words, and a refusal in the server's alone (checks)",
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Loading…')).toHaveAttribute('role', 'status')
    const refused = await canvas.findByRole('alert')
    expect(refused).toHaveTextContent(/^This login link has expired\.$/)
    expect(canvas.queryByText('Could not load')).toBeNull()
    answer()
    expect(await canvas.findByText('Adding laptop')).toBeVisible()
    expect(canvas.queryByText('Loading…')).toBeNull()
  },
}

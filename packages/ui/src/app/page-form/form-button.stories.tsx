import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Answered, Form, Input, Page, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A page form that adds a device: its button says what it does while the call runs

const meta = { title: 'Page form/Its button', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const addDevice = page(
  'add-device',
  Page({
    title: 'Add a device',
    children: Form({
      submit: 'Add device',
      sending: 'Adding…',
      call: 'add-device',
      children: [Input({ name: 'name', label: 'Name', required: true }), Answered({ title: 'Added', children: Text({ children: 'The device can join now.' }) })],
    }),
  }),
)

/** Lets the story's call answer when the play says so. */
let answer: () => void = () => undefined

const Console = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [addDevice.toModel()], rows: { notes: [] } }).client
    const invoke = () => new Promise((resolve) => (answer = () => resolve({ ok: true })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/add-device" />
    </div>
  )
}

export const Sending: StoryObj = {
  name: 'Its button says what it does while it sends (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'laptop')
    await userEvent.click(canvas.getByRole('button', { name: 'Add device' }))
    const busy = await canvas.findByRole('button', { name: /Adding…/ })
    expect(busy).toBeDisabled()
    answer()
    expect(await canvas.findByText('The device can join now.')).toBeVisible()
    await waitFor(() => expect(canvas.queryByRole('button', { name: /Adding…/ })).toBeNull())
  },
}

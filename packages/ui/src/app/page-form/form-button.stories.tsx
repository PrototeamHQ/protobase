import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { Answered, Form, Input, Link, Page, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A page form that adds a device: its button says what it does while the call runs

const meta = { title: 'Page form/Its button', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const network = page('network', Page({ title: 'Network', children: Text({ children: 'Your devices' }) }))

const addDevice = page(
  'add-device',
  Page({
    title: 'Add a device',
    children: Form({
      submit: 'Add device',
      sending: 'Adding…',
      call: 'add-device',
      beside: Link({ to: { kind: 'page', page: 'network' }, children: 'Cancel' }),
      children: [Input({ name: 'name', label: 'Name', required: true }), Answered({ title: 'Added', children: Text({ children: 'The device can join now.' }) })],
    }),
  }),
)

// The same form where the server refuses the login link: the refusal is one red line right above the button
const refused = page(
  'add-device-refused',
  Page({
    title: 'Add a device',
    children: Form({ submit: 'Add device', sending: 'Adding…', call: 'join-device', failure: 'line', children: Input({ name: 'name', label: 'Name', required: true }) }),
  }),
)

/** Lets the story's call answer when the play says so. */
let answer: () => void = () => undefined

const Console = ({ url = '/add-device' }: { url?: string }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [addDevice.toModel(), refused.toModel(), network.toModel()], rows: { notes: [] } }).client
    const invoke = (name: string) =>
      name === 'join-device'
        ? Promise.reject(new ApiError({ type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'This login link has expired.' }))
        : new Promise((resolve) => (answer = () => resolve({ ok: true })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={url} />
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

export const RefusalLine: StoryObj = {
  name: 'A refusal shows as a red line right above its button (checks)',
  render: () => <Console url="/add-device-refused" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'laptop')
    const button = canvas.getByRole('button', { name: 'Add device' })
    await userEvent.click(button)
    const line = await canvas.findByRole('alert')
    expect(line).toHaveTextContent(/^This login link has expired\.$/)
    // Right above the button's row, and the only place it shows
    expect(line.nextElementSibling).toContainElement(button)
    expect(canvas.getAllByText('This login link has expired.')).toHaveLength(1)
  },
}

export const LinkBeside: StoryObj = {
  name: 'A link sits beside its button (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const cancel = await canvas.findByRole('link', { name: 'Cancel' })
    expect(cancel).toHaveAttribute('href', '/network')
    expect(cancel.closest('div')).toContainElement(canvas.getByRole('button', { name: 'Add device' }))
    await userEvent.click(cancel)
    expect(await canvas.findByText('Your devices')).toBeVisible()
  },
}

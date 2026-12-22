import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { Answered, Form, FunctionData, Input, Link, Page, Text, page } from '@protobase/layout'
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
      submit: [{ when: '@form.sending', text: 'Adding…' }, { text: 'Add device' }],
      call: 'add-device',
      beside: Link({ to: { kind: 'page', page: 'network' }, children: 'Cancel' }),
      children: [Input({ name: 'name', label: 'Name', required: true }), Answered({ title: 'Added', again: 'Add another device', focus: true, children: Text({ children: 'The device can join now.' }) })],
    }),
  }),
)

// The same form where the server refuses the login link: the refusal is one red line right above the button
const refused = page(
  'add-device-refused',
  Page({
    title: 'Add a device',
    children: Form({ submit: [{ when: '@form.sending', text: 'Adding…' }, { text: 'Add device' }], call: 'join-device', failure: 'line', children: Input({ name: 'name', label: 'Name', required: true }) }),
  }),
)

// Adding a user to an app: ticked, the box adds the person themself, and the button says so
const addUser = page(
  'add-user',
  Page({
    title: 'Add a user',
    children: Form({
      submit: [{ when: '@form.myself = true', text: 'Add yourself' }, { text: 'Add user' }],
      call: 'add-user',
      children: [
        Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }),
        FunctionData({
          name: 'me',
          function: 'whoami',
          children: Input({
            name: 'email',
            label: 'Email',
            help: [{ when: '@form.myself = true', text: 'Your own console address.' }, { text: 'Who gets the invitation.' }],
            disabled: '@form.myself = true',
            value: [{ when: '@form.myself = true', text: '{{@data.me.email}}' }],
          }),
        }),
      ],
    }),
  }),
)

// A new app's name, whose help says the address it becomes once something is typed, as the server works it out
const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create app',
      call: 'create-app',
      children: [
        FunctionData({ name: 'slug', function: 'app-slug', query: { name: '{{@form.name}}' } }),
        Input({ name: 'name', label: 'Name', help: [{ when: "@form.name:* AND @form.name != ''", text: 'Its address: {{@data.slug.slug}}' }, { text: 'Letters, digits, spaces.' }] }),
      ],
    }),
  }),
)

// The same form that sends { self: true, role } for the person themself and { email, role } for anyone else
const addUserOwnBody = page(
  'add-user-body',
  Page({
    title: 'Add a user',
    children: Form({
      submit: [{ when: '@form.myself = true', text: 'Add yourself' }, { text: 'Add user' }],
      call: 'add-user',
      body: { self: true, email: '{{@form.email}}', role: 'member' },
      leaveOut: { self: 'NOT @form.myself = true', email: '@form.myself = true' },
      again: true,
      children: [Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }), Input({ name: 'email', label: 'Email' })],
    }),
  }),
)

/** What the add-user call was sent. */
let added: unknown

/** Lets the story's call answer when the play says so. */
let answer: () => void = () => undefined

const Console = ({ url = '/add-device' }: { url?: string }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [addDevice.toModel(), refused.toModel(), network.toModel(), addUser.toModel(), newApp.toModel(), addUserOwnBody.toModel()], rows: { notes: [] } }).client
    const invoke = (name: string, options?: InvokeOptions) => {
      if (name === 'whoami') return Promise.resolve({ email: 'story@example.test' })
      if (name === 'app-slug') return Promise.resolve({ slug: String(options?.query?.name ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-') })
      if (name === 'add-user') {
        added = options?.body
        return Promise.resolve({ ok: true })
      }
      if (name === 'join-device') return Promise.reject(new ApiError({ type: 'about:blank', title: 'Unprocessable Content', status: 422, detail: 'This login link has expired.' }))
      return new Promise((resolve) => (answer = () => resolve({ ok: true })))
    }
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

export const WordsFollowABox: StoryObj = {
  name: 'Its button says what a ticked box makes of it (checks)',
  render: () => <Console url="/add-user" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('button', { name: 'Add user' })).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Add yourself' }))
    expect(await canvas.findByRole('button', { name: 'Add yourself' })).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Add user' })).toBeNull()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Add yourself' }))
    expect(await canvas.findByRole('button', { name: 'Add user' })).toBeVisible()
  },
}

export const HeldWhileTicked: StoryObj = {
  name: 'An input shows and sends another value, greyed, while a box is ticked (checks)',
  render: () => <Console url="/add-user" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const email = await canvas.findByRole('textbox', { name: 'Email' })
    await userEvent.type(email, 'ana@shop.example')
    expect(canvas.getByText('Who gets the invitation.')).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Add yourself' }))
    await waitFor(() => expect(email).toHaveValue('story@example.test'))
    expect(email).toBeDisabled()
    expect(canvas.getByText('Your own console address.')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Add yourself' }))
    await waitFor(() => expect(added).toEqual({ myself: true, email: 'story@example.test' }))
  },
}

export const HeldThenFreed: StoryObj = {
  name: 'What was typed comes back once the box is unticked (checks)',
  render: () => <Console url="/add-user" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const email = await canvas.findByRole('textbox', { name: 'Email' })
    await userEvent.type(email, 'ana@shop.example')
    const box = canvas.getByRole('checkbox', { name: 'Add yourself' })
    await userEvent.click(box)
    await waitFor(() => expect(email).toHaveValue('story@example.test'))
    await userEvent.click(box)
    await waitFor(() => expect(email).toHaveValue('ana@shop.example'))
    expect(email).toBeEnabled()
  },
}

export const StartAgain: StoryObj = {
  name: 'Once sent, a button starts the form again, empty (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'laptop')
    await userEvent.click(canvas.getByRole('button', { name: 'Add device' }))
    await canvas.findByRole('button', { name: /Adding…/ })
    answer()
    await userEvent.click(await canvas.findByRole('button', { name: 'Add another device' }))
    expect(await canvas.findByRole('textbox', { name: 'Name' })).toHaveValue('')
    expect(canvas.queryByText('The device can join now.')).toBeNull()
  },
}

export const FocusToResult: StoryObj = {
  name: 'Once sent, the focus moves to what it says (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'laptop')
    await userEvent.click(canvas.getByRole('button', { name: 'Add device' }))
    await canvas.findByRole('button', { name: /Adding…/ })
    answer()
    const heading = await canvas.findByRole('heading', { name: 'Added' })
    await waitFor(() => expect(heading).toHaveFocus())
  },
}

export const TypedHelp: StoryObj = {
  name: 'Its help says what is typed becomes (checks)',
  render: () => <Console url="/new-app" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const name = await canvas.findByRole('textbox', { name: 'Name' })
    expect(canvas.getByText('Letters, digits, spaces.')).toBeVisible()
    await userEvent.type(name, 'My Shop')
    expect(await canvas.findByText('Its address: my-shop')).toBeVisible()
    expect(canvas.queryByText('Letters, digits, spaces.')).toBeNull()
    await userEvent.clear(name)
    expect(await canvas.findByText('Letters, digits, spaces.')).toBeVisible()
  },
}

export const LeavesKeysOut: StoryObj = {
  name: 'Its body leaves out a key for one answer (checks)',
  render: () => <Console url="/add-user-body" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Email' }), 'ana@shop.example')
    await userEvent.click(canvas.getByRole('button', { name: 'Add user' }))
    await waitFor(() => expect(added).toEqual({ email: 'ana@shop.example', role: 'member' }))
    added = undefined
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Add yourself' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Add yourself' }))
    await waitFor(() => expect(added).toEqual({ self: true, role: 'member' }))
  },
}

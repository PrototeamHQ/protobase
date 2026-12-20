import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Connect, Form, FunctionData, Input, Page, Text, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A New app form's code host part: connected already, as a read says, its fields show at once under its own words, and
// back from the host's window, which sends nothing, the page reads the host again

const meta = { title: 'Create page/Connect when connected already', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: [
      FunctionData({ name: 'host', function: 'host-status', loading: false }),
      Form({
        submit: 'Create',
        call: 'create-app',
        children: [
          Input({ name: 'name', label: 'Name' }),
          Connect({
            name: 'repo',
            function: 'install-url',
            label: 'Connect the code host',
            connected: '@read.host.value.connected = true',
            connectedLabel: 'Add an account or repository',
            connectedHelp: 'Added repositories? Close the host’s window, and they show up here.',
            rereads: true,
            children: Text({ children: 'Accounts: {{@read.host.value.accounts}}' }),
          }),
        ],
      }),
    ],
  }),
)

let reads = 0

const Console = () => {
  const [client] = useState(() => {
    reads = 0
    const base = fakeApi({ resources: [], pages: [newApp.toModel()], rows: {} }).client
    const invoke = async (name: string) => {
      if (name === 'host-status') {
        reads += 1
        return { connected: true, accounts: reads > 1 ? 'acme, lab' : 'acme' }
      }
      if (name === 'install-url') return { url: 'https://code.example/settings' }
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/new-app" />
    </div>
  )
}

export const Connected: StoryObj = {
  name: 'Connected already, it shows its fields at once, and reads the host again on the way back (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Accounts: acme')).toBeVisible())
    await waitFor(() => expect(canvas.getByText('Added repositories? Close the host’s window, and they show up here.')).toBeVisible())
    // The host's window opens, and sends nothing back
    const opened = { location: { href: '' }, close: () => undefined }
    const open = window.open
    window.open = (() => opened) as unknown as typeof window.open
    await userEvent.click(canvas.getByRole('button', { name: 'Add an account or repository' }))
    await waitFor(() => expect(opened.location.href).toBe('https://code.example/settings'))
    window.open = open
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(canvas.getByText('Accounts: acme, lab')).toBeVisible())
  },
}

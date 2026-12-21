import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Connect, Form, Input, Page, Show, Text, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Page form/A refused send and a refused connect', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Add user: a refused email takes the focus, as the browser's own check does; New app: a connect the server refuses
// says its words alone, as an alert
const addUser = page(
  'add-user',
  Page({
    title: 'Add user',
    children: [
      Form({ submit: 'Add user', call: 'add-user', children: [Input({ name: 'name', label: 'Name' }), Input({ name: 'email', label: 'Email', type: 'email', required: true, browserChecks: true })] }),
      Form({ submit: 'Create', call: 'create-app', children: [Show({ when: 'NOT @read.repo.failed', children: Text({ children: 'The code host asks which repositories to share.' }) }), Connect({ name: 'repo', function: 'install-url', label: 'Connect the code host', failure: 'line' })] }),
    ],
  }),
)

const Console = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], pages: [addUser.toModel()], rows: {} }).client
    const invoke = async (name: string) => {
      if (name === 'install-url') throw new Error('Could not start connecting the code host')
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/add-user" />
    </div>
  )
}

export const Refused: StoryObj = {
  name: 'A refused email takes the focus, and a refused connect says the server’s words alone (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Name' }), 'Bo')
    await userEvent.click(canvas.getByRole('button', { name: 'Add user' }))
    await waitFor(() => expect(document.activeElement).toBe(canvas.getByRole('textbox', { name: /Email/ })))
    const open = window.open
    window.open = (() => ({ location: { href: '' }, close: () => undefined })) as unknown as typeof window.open
    await userEvent.click(canvas.getByRole('button', { name: 'Connect the code host' }))
    window.open = open
    // The email's browser check is an alert of its own, so the connect's is found by its words
    expect((await canvas.findByText('Could not start connecting the code host')).closest('[role="alert"]')).toHaveTextContent('Could not start connecting the code host')
    expect(canvas.queryByText('Not connected')).toBeNull()
    // The page reads the refusal too, and takes the notes away
    await waitFor(() => expect(canvas.queryByText('The code host asks which repositories to share.')).toBeNull())
  },
}

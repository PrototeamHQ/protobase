import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Dialog, Input, Page, Select, Show, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Dialogs that stay and buttons beside them', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Set mail server: Send test email at the dialog's start, "Sending…" while it runs, its line under the inputs until an
// answer changes, and the server's refusal as a red line. Move to another server: a sentence where no server can take
// it, and the dialog stays open once the move started, to say so
const staff = page('staff', Page({ title: 'Staff', children: [Action({ name: 'set_mail' }), Action({ name: 'move' })] }), {
  actions: (a) => [
    a.flow('set_mail', {
      label: 'Set mail server',
      steps: [
        { dialog: 'mail', buttons: [{ label: 'Send test email', place: 'start', sending: 'Sending…', failure: 'line', calls: [{ call: 'test-mail', body: { to: '{{@form.to}}' } }], ran: 'The server took the test email.' }] },
        { call: 'set-mail' },
      ],
    }),
    a.flow('move', { label: 'Move', steps: [{ dialog: 'move' }, { call: 'move', body: { to: '{{@form.server}}' } }] }),
  ],
}).toModel()

const mail = dialog('mail', Dialog({ title: 'Set mail server', children: Input({ name: 'to', label: 'Send the test to', defaultValue: 'ana@lab.example' }) })).toModel().tree
const move = dialog(
  'move',
  Dialog({
    title: 'Move to another server',
    stays: true,
    children: [
      Select({ name: 'server', label: 'Server', choices: { function: 'servers' }, none: 'No other server can take it.' }),
      Show({ when: '@form.sent', children: Text({ children: 'The move is on its way.' }) }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [mail, move].map((tree, at) => ({ name: at === 0 ? 'mail' : 'move', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }))

let release: () => void = () => {}
const Staff = ({ servers = [] }: { servers?: Array<{ id: string; name: string }> }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...staff, reads: compileReadPlan(staff.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'servers') return servers
      if (name === 'test-mail') {
        await new Promise<void>((done) => (release = done))
        if ((options?.body as { to?: string }).to === 'nobody@lab.example') throw new Error('The server refused the address')
        return { ok: true }
      }
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/staff" />
    </div>
  )
}

export const MoreButton: StoryObj = {
  name: 'Its start, its busy words, its line under the inputs, and a refusal in red (checks)',
  render: () => <Staff />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Set mail server' }))
    const body = within(await within(document.body).findByRole('dialog'))
    const send = body.getByRole('button', { name: 'Send test email' })
    // At the start, before Cancel
    expect(send.compareDocumentPosition(body.getByRole('button', { name: 'Cancel' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(send)
    await waitFor(() => expect(body.getByRole('button', { name: 'Sending…' })).toBeVisible())
    release()
    const line = await body.findByText('The server took the test email.')
    expect(body.getByRole('textbox').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // An answer changed: the line goes
    await userEvent.clear(body.getByRole('textbox'))
    await userEvent.type(body.getByRole('textbox'), 'nobody@lab.example')
    await waitFor(() => expect(body.queryByText('The server took the test email.')).toBeNull())
    await userEvent.click(body.getByRole('button', { name: 'Send test email' }))
    release()
    const refusal = await body.findByText('The server refused the address')
    expect(refusal).toHaveClass('text-danger-text')
  },
}

export const NoServer: StoryObj = {
  name: 'A sentence in place of a select with no choices (checks)',
  render: () => <Staff />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Move' }))
    const body = within(await within(document.body).findByRole('dialog'))
    expect(await body.findByText('No other server can take it.')).toBeVisible()
    expect(body.queryByRole('combobox')).toBeNull()
  },
}

export const Stays: StoryObj = {
  name: 'It stays open to say the move started, with Close alone (checks)',
  render: () => <Staff servers={[{ id: 'eu2', name: 'eu2' }]} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Move' }))
    const body = within(await within(document.body).findByRole('dialog'))
    await userEvent.selectOptions(await body.findByRole('combobox', { name: 'Server' }), 'eu2')
    await userEvent.click(body.getByRole('button', { name: 'Move' }))
    expect(await body.findByText('The move is on its way.')).toBeVisible()
    expect(body.queryByRole('button', { name: 'Move' })).toBeNull()
    await userEvent.click(body.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
  },
}

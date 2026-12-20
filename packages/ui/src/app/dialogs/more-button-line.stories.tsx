import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Input, Page, Show, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A dialog button that says it ran', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Set mail server: Send test email says in the dialog that the server took it, and the dialog's line follows @form.sent
const settings = page(
  'settings',
  Page({ title: 'Settings', children: Action({ name: 'set_mail' }) }),
  {
    actions: (a) => [
      a.flow('set_mail', {
        label: 'Set mail server',
        steps: [{ dialog: 'mail', buttons: [{ label: 'Send test email', calls: [{ call: 'test-mail', body: { to: '{{@form.to}}' } }], ran: 'The server took the test email: it is on its way to {{@form.to}}.' }] }, { call: 'set-mail' }],
      }),
    ],
  },
).toModel()

const tree = dialog('mail', Dialog({ title: 'Set mail server', children: [Input({ name: 'to', label: 'Send the test to', defaultValue: 'ana@lab.example' }), Show({ when: '@form.sent', children: Text({ children: 'Tested.' }) })] })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'mail', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const calls: string[] = []

const Settings = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string) => {
      calls.push(name)
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/settings" />
    </div>
  )
}

export const SaysItRan: StoryObj = {
  name: 'Its success is a line in the dialog, and the form is sent (checks)',
  render: () => <Settings />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    calls.length = 0
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Set mail server' }))
    const body = within(document.body)
    await userEvent.click(await body.findByRole('button', { name: 'Send test email' }))
    await waitFor(() => expect(body.getByText('The server took the test email: it is on its way to ana@lab.example.')).toBeVisible())
    expect(body.getByText('Tested.')).toBeVisible()
    expect(body.queryByText('Send test email: done')).toBeNull()
    expect(calls).toEqual(['test-mail'])
    // The dialog stays open for its own button
    expect(body.getByRole('dialog')).toBeVisible()
  },
}

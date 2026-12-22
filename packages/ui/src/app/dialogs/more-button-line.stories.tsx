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

// Set mail server as the console has it: a password field, Cancel held while it saves, and a test the server takes
// yet refuses, `{ delivered: false, error }`, shown as the dialog's red line
const strict = page(
  'strict',
  Page({ title: 'Settings', children: Action({ name: 'set_mail' }) }),
  {
    actions: (a) => [
      a.flow('set_mail', {
        label: 'Set mail server',
        steps: [
          {
            dialog: 'strict_mail',
            buttons: [
              {
                label: 'Send test email',
                checks: false,
                calls: [{ call: 'test-mail', name: 'test' }],
                ran: [{ text: 'The test email is on its way.' }],
                refused: [{ when: '@data.test.delivered = false', text: '{{@data.test.error}}' }],
              },
            ],
          },
          { call: 'set-mail', body: { password: '{{@form.password}}' } },
        ],
      }),
    ],
  },
).toModel()

const strictTree = dialog('strict_mail', Dialog({ title: 'Set mail server', holdCancel: true, initialFocus: 'close', children: [Input({ name: 'sender', label: 'Sender', type: 'email', required: true, browserChecks: true }), Input({ name: 'port', label: 'Port', type: 'number', spin: true, defaultValue: 587 }), Input({ name: 'password', label: 'Password', type: 'password' })] })).toModel().tree
const strictDialogs: DialogModel[] = [{ name: 'strict_mail', tree: strictTree, reads: compileReadPlan(strictTree as LayoutNode, { models: {} }).plan }]

let delivered = false
let saved: () => void = () => {}

const StrictSettings = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...strict, reads: compileReadPlan(strict.tree, { models: {} }).plan }], dialogs: strictDialogs }).client
    const invoke = (name: string) => (name === 'test-mail' ? Promise.resolve(delivered ? { delivered: true } : { delivered: false, error: 'The relay refused the sender address.' }) : new Promise((done) => (saved = () => done({ ok: true }))))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/strict" />
    </div>
  )
}

export const RefusedByItsAnswer: StoryObj = {
  name: 'A password field, a test its answer refuses, and Cancel held while it saves (checks)',
  render: () => <StrictSettings />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    delivered = false
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Set mail server' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Set mail server' }))
    // It opens with focus on the × in its header, which a screen reader hears as Close
    await waitFor(() => expect(document.activeElement).toBe(body.getByRole('button', { name: 'Close' })))
    // The browser's own password field, which a screen reader announces as one
    const password = body.getByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    expect(password).toHaveAttribute('autocomplete', 'new-password')
    // The port is the browser's own number field, a spin button
    expect(body.getByRole('spinbutton', { name: 'Port' })).toHaveValue(587)
    await userEvent.type(password, 'hunter2hunter2')
    await userEvent.click(body.getByRole('button', { name: 'Send test email' }))
    await waitFor(() => expect(body.getByText('The relay refused the sender address.')).toBeVisible())
    expect(body.queryByText('The test email is on its way.')).toBeNull()
    delivered = true
    await userEvent.click(body.getByRole('button', { name: 'Send test email' }))
    await waitFor(() => expect(body.getByText('The test email is on its way.')).toBeVisible())
    expect(body.queryByText('The relay refused the sender address.')).toBeNull()
    // The test went while the sender was empty, as its button skips the inputs' checks
    expect(body.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    // Its own button is refused in the browser's words while the sender is missing, then while it is no address
    const sender = body.getByRole('textbox', { name: /Sender/ }) as HTMLInputElement
    await userEvent.click(body.getByRole('button', { name: 'Set mail server' }))
    expect(sender.validationMessage).not.toBe('')
    expect(await body.findByText(sender.validationMessage)).toBeVisible()
    await userEvent.type(sender, 'not-an-address')
    await waitFor(() => expect(sender.validity.typeMismatch).toBe(true))
    await userEvent.click(body.getByRole('button', { name: 'Set mail server' }))
    expect(await body.findByText(sender.validationMessage)).toBeVisible()
    await userEvent.clear(sender)
    await userEvent.type(sender, 'mail@lab.example')
    await userEvent.click(body.getByRole('button', { name: 'Set mail server' }))
    await waitFor(() => expect(body.getByRole('button', { name: 'Cancel' })).toBeDisabled())
    // Esc still closes it while it saves, as Cancel alone is held
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Set mail server' })).toBeNull())
    saved()
  },
}

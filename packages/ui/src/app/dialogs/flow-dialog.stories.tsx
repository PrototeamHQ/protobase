import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'
import { sendActions, sendDialogs, sendFunctions, sendTexts } from './send-invoice-domain'

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })

const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))
const views = salesViews.map((view) => (view.resource === 'invoices' ? { ...view, actions: [...view.actions, ...sendActions] } : view))

// An app with no UI plugin: the dialog, its preview and the send are all the server's. `held` keeps the preview of
// one From from answering until it resolves.
const FlowApp = ({ held }: { held?: { from: string; until: Promise<void> } }) => {
  const [sent, setSent] = useState<unknown>()
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views, rows: salesRows, dialogs: sendDialogs(models), texts: sendTexts }).client
    const send = sendFunctions(setSent)
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'send-preview' && held && options?.query?.from === held.from) await held.until
      return send(name, options)
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices/7" workspace="Veldhuis Supply" />
      {sent !== undefined && <output aria-label="Sent">{JSON.stringify(sent)}</output>}
    </div>
  )
}

const meta = { title: 'Record page/Flow dialogs', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const open = async (canvasElement: HTMLElement, label: string, title: string) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: label }))
  return within(await within(document.body).findByRole('dialog', { name: title }))
}

/** Send: the preview of what goes out, and a warning while From is an address the sender may not use. */
export const Send: StoryObj = {
  render: () => <FlowApp />,
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    await dialog.findByText('Invoice INV-1107')
  },
}

/** A From the sender may use: the preview reads again with it, and the send posts what the dialog shows. */
export const SendFromAnother: StoryObj = {
  render: () => <FlowApp />,
  name: 'Send (another From)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    expect(await dialog.findByText(/You may not send from old@veldhuis.example/)).toBeVisible()
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'From' }), 'sam@veldhuis.example')
    expect(await dialog.findByRole('group', { name: 'Signature' })).toBeVisible()
    await waitFor(() => expect(dialog.queryByText(/You may not send from/)).toBeNull())
    await userEvent.click(dialog.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Sent' })).toHaveTextContent('{"id":7,"kind":"send","number":"INV-1107","from":"sam@veldhuis.example","signature":"sender"}'))
  },
}

/** The send refuses the From address with a problem that names no input: it shows where `<Errors />` sits, and the dialog stays open. */
// A promise the story's play resolves, which holds an answer until then
const gate = () => {
  let open = () => {}
  const until = new Promise<void>((resolve) => (open = resolve))
  return { until, open }
}

/** While the preview reads again for another From, the button waits, so the send never goes out with the older preview. */
export const SendWhilePreviewReads: StoryObj = {
  loaders: [() => ({ preview: gate() })],
  render: (_args, { loaded }) => <FlowApp held={{ from: 'sam@veldhuis.example', until: loaded.preview.until }} />,
  name: 'Send (preview reading)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement, loaded }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    await dialog.findByText(/You may not send from old@veldhuis.example/)
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'From' }), 'sam@veldhuis.example')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send' })).toBeDisabled())
    loaded.preview.open()
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled())
  },
}

export const SendRefused: StoryObj = {
  render: () => <FlowApp />,
  name: 'Send (refused)',
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    await dialog.findByText('Invoice INV-1107')
    await userEvent.click(dialog.getByRole('button', { name: 'Send' }))
    expect(await dialog.findByText('You may not send from old@veldhuis.example')).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Send' })).toBeDisabled()
  },
}

/** Send again: a To the send refuses shows under To, and the browser refuses one that is no address before anything is sent. */
export const SendAgainRefused: StoryObj = {
  render: () => <FlowApp />,
  name: 'Send again (To refused)',
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement, 'Send again', 'Send again')
    const to = await dialog.findByRole('textbox', { name: 'To' })
    await userEvent.clear(to)
    await userEvent.type(to, 'nobody')
    await userEvent.click(dialog.getByRole('button', { name: 'Send again' }))
    expect(await dialog.findByText('Enter one email address, such as name@example.com')).toBeVisible()
    await userEvent.clear(to)
    await userEvent.type(to, 'ap@client.com')
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'From' }), 'billing@veldhuis.example')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send again' })).toBeEnabled())
    await userEvent.click(dialog.getByRole('button', { name: 'Send again' }))
    expect(await dialog.findByText('Send to an address of a client')).toBeVisible()
  },
}

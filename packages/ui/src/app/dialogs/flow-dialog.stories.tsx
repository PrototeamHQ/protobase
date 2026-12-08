import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { Link, Page, Text, Trans, page, type DialogModel } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'
import { sendActions, sendDialogs, sendFunctions, sendSteps, sendTexts } from './send-invoice-domain'

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })

const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))
// Prepare and send: a call before the dialog, which runs as the button is pressed and marks the draft sent, so the
// flow's own `when` stops holding while it runs
const prepareAndSend: ActionModel = { name: 'prepare_send', label: 'Prepare and send', bulk: false, when: "status = 'draft'", reason: 'Only a draft', run: { kind: 'flow', steps: [{ call: 'prepare-invoice', body: { id: '{{id}}' } }, ...sendSteps('send')] } }
const views = salesViews.map((view) => (view.resource === 'invoices' ? { ...view, actions: [...view.actions, ...sendActions, prepareAndSend] } : view))

const prepareOnly = salesViews.map((view) => (view.resource === 'invoices' ? { ...view, actions: [prepareAndSend] } : view))
const readOnly = { read: true, create: false, update: false, delete: false, conditional: [] }

const notDraft = new ApiError({ type: 'urn:protobase:problem:not-draft', title: 'Refused', status: 409, detail: 'The invoice is no draft' })

// An app with no UI plugin: the dialog, its preview and the send are all the server's. `held` keeps the preview of
// one From, or of none, from answering until it resolves; `prepare` holds Prepare's call until it resolves, or refuses it;
// `sending` holds each send until it resolves. `alone` leaves Prepare and send the only thing a reader may do with an invoice.
const FlowApp = ({ held, prepare, sending, alone }: { held?: { from?: string; until: Promise<void> }; prepare?: { until: Promise<void> } | 'refuse'; sending?: Promise<void>; alone?: boolean }) => {
  const [sent, setSent] = useState<unknown>()
  const [prepared, setPrepared] = useState<unknown>()
  const [tries, setTries] = useState(0)
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views: alone ? prepareOnly : views, rows: salesRows, dialogs: sendDialogs(models), texts: sendTexts, ...(alone && { permissions: { invoices: readOnly } }) }).client
    const send = sendFunctions(setSent)
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'prepare-invoice') {
        if (prepare === 'refuse') throw notDraft
        await prepare?.until
        await base.update('invoices', '7', { status: 'sent' }, '*')
        setPrepared(options?.body)
        return { prepared: true }
      }
      if (name === 'send-invoice') setTries((count) => count + 1)
      if (name === 'send-invoice') await sending
      if (name === 'send-preview' && held && options?.query?.from === held.from) await held.until
      return send(name, options)
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices/7" workspace="Veldhuis Supply" />
      {sent !== undefined && <output aria-label="Sent">{JSON.stringify(sent)}</output>}
      {prepared !== undefined && <output aria-label="Prepared">{JSON.stringify(prepared)}</output>}
      <output aria-label="Sends tried">{tries}</output>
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

/** While the first preview reads, the button waits too. */
export const SendBeforePreview: StoryObj = {
  loaders: [() => ({ preview: gate() })],
  render: (_args, { loaded }) => <FlowApp held={{ until: loaded.preview.until }} />,
  name: 'Send (first preview reading)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement, loaded }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    expect(dialog.getByRole('button', { name: 'Send' })).toBeDisabled()
    loaded.preview.open()
    await dialog.findByText('Invoice INV-1107')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled())
  },
}

/**
 * The send refuses the From address with a problem that names no input: it shows where `<Errors />` sits, the dialog
 * stays open, and Send stays active, so pressing it again tries again.
 */
export const SendRefused: StoryObj = {
  render: () => <FlowApp />,
  name: 'Send (refused)',
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    await dialog.findByText('Invoice INV-1107')
    await userEvent.click(dialog.getByRole('button', { name: 'Send' }))
    expect(await dialog.findByText('You may not send from old@veldhuis.example')).toBeVisible()
    expect(within(canvasElement).getByRole('status', { name: 'Sends tried' })).toHaveTextContent('1')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled())
    await userEvent.click(dialog.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Sends tried' })).toHaveTextContent('2'))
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

/**
 * A call before the dialog runs as the button is pressed, and the dialog opens once it answered. It marks the draft
 * sent, so the flow's `when` no longer holds, and the flow still finishes.
 */
export const PrepareAndSend: StoryObj = {
  loaders: [() => ({ prepare: gate() })],
  render: (_args, { loaded }) => <FlowApp prepare={{ until: loaded.prepare.until }} />,
  name: 'Prepare and send',
  tags: ['play', '!dev'],
  play: async ({ canvasElement, loaded }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Prepare and send' }))
    expect(within(document.body).queryByRole('dialog', { name: 'Send invoice' })).toBeNull()
    loaded.prepare.open()
    expect(await within(canvasElement).findByRole('status', { name: 'Prepared' })).toHaveTextContent('{"id":7}')
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Send invoice' }))
    await dialog.findByText('Invoice INV-1107')
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'From' }), 'billing@veldhuis.example')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Prepare and send' })).toBeEnabled())
    await userEvent.click(dialog.getByRole('button', { name: 'Prepare and send' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Sent' })).toHaveTextContent('"from":"billing@veldhuis.example"'))
  },
}

/** A call before the dialog that fails shows its problem as a plain action's does, and the dialog does not open. */
export const PrepareRefused: StoryObj = {
  render: () => <FlowApp prepare="refuse" />,
  name: 'Prepare and send (refused)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Prepare and send' }))
    await waitFor(() => expect(within(document.body).getByText('The invoice is no draft')).toBeVisible())
    expect(within(document.body).queryByRole('dialog', { name: 'Send invoice' })).toBeNull()
  },
}

// A shop that draws invoices from a billing app: the Send flow, its dialog, the preview and the send are the billing
// app's, and the shop's own functions refuse every call. The shop's texts have the key of the dialog's refusal too,
// which its own Mail page shows, beside a link to a resource no /meta has.
const billing = { url: 'https://billing.example.com/api/v1', label: 'Billing', resources: ['invoices'] }
const shopTexts = { locale: 'en', messages: { 'send.from_refused': 'The shop does not mail from {from}' } }
const mail = page(
  'mail',
  Page({ title: 'Mail', children: [Text({ children: Trans({ i18nKey: 'send.from_refused', values: { from: 'old@veldhuis.example' } }) }), Link({ to: { kind: 'record', resource: 'ghosts', key: 1 }, children: 'A lost link' })] }),
)
// The billing app's Send dialog with a link to its own invoice and one to its company, which the shop does not draw from
// it: the shop has companies of its own, which are others.
const billingDialogs = sendDialogs(models).map((dialog): DialogModel => {
  if (dialog.name !== 'send_invoice') return dialog
  const links = [Link({ to: { kind: 'record', resource: 'invoices', key: '{{id}}' }, children: 'This invoice' }), Link({ to: { kind: 'record', resource: 'companies', key: '{{company_id}}' }, children: 'Its company' })]
  return { ...dialog, tree: { ...dialog.tree, children: [...dialog.tree.children, ...links] } }
})
const companies = salesResources.filter((model) => model.name === 'companies')

const ShopWithBilling = () => {
  const [sent, setSent] = useState<unknown>()
  const [clients] = useState(() => {
    const shopApi = fakeApi({ resources: companies, views: salesViews.filter((view) => view.resource === 'companies'), pages: [mail.toModel()], rows: { companies: salesRows.companies }, texts: shopTexts, sources: [billing] }).client
    const shop = { ...shopApi, invoke: () => Promise.reject(new Error('The shop has no functions')) } as typeof shopApi
    const billingApi = fakeApi({ resources: salesResources, views, rows: salesRows, dialogs: billingDialogs, texts: sendTexts }).client
    const source = { ...billingApi, invoke: sendFunctions(setSent) } as typeof billingApi
    return { shop, sources: { [billing.url]: source } }
  })
  return (
    <div className="h-screen">
      <App client={clients.shop} sources={clients.sources} auth={session} initialUrl="/invoices/7" workspace="Shop" />
      {sent !== undefined && <output aria-label="Sent">{JSON.stringify(sent)}</output>}
    </div>
  )
}

/**
 * A source's Send runs on the source: its dialog opens in the shop, in the source's texts, reads its preview from the
 * source and sends there. The shop's own page reads the shop's text for the key both have. The dialog's link to the
 * source's company, which the shop does not draw from it, looks like any link, and pressing it says so in a toast
 * rather than open the shop's own company. A link of the shop's own to a resource it does not have opens Not found.
 */
export const SendFromSource: StoryObj = {
  render: () => <ShopWithBilling />,
  name: 'Send (from a source)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement, 'Send', 'Send invoice')
    expect(await dialog.findByText(/You may not send from old@veldhuis.example/)).toBeVisible()
    expect(dialog.queryByText(/The shop does not mail/)).toBeNull()
    expect(dialog.getByRole('link', { name: 'This invoice' })).toHaveAttribute('href', '/invoices/7')
    const company = dialog.getByRole('link', { name: 'Its company' })
    expect(company).not.toHaveAttribute('href')
    expect(company.className).toBe(dialog.getByRole('link', { name: 'This invoice' }).className)
    const title = document.title
    await userEvent.click(company)
    expect(await within(document.body).findByRole('alert')).toHaveTextContent('This resource is not available on the remote server.')
    company.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(within(document.body).getAllByRole('alert')).toHaveLength(2))
    expect(document.title).toBe(title)
    expect(within(document.body).getByRole('dialog', { name: 'Send invoice' })).toBeVisible()
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'From' }), 'billing@veldhuis.example')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled())
    await userEvent.click(dialog.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Sent' })).toHaveTextContent('{"id":7,"kind":"send","number":"INV-1107","from":"billing@veldhuis.example","signature":"sender"}'))
    await userEvent.click(within(canvasElement).getByRole('link', { name: 'Mail' }))
    expect(await within(canvasElement).findByText('The shop does not mail from old@veldhuis.example')).toBeVisible()
    const alerts = within(document.body).queryAllByRole('alert').length
    await userEvent.click(within(canvasElement).getByRole('link', { name: 'A lost link' }))
    expect(await within(canvasElement).findByRole('heading', { name: 'Not found' })).toBeVisible()
    expect(within(document.body).queryAllByRole('alert').length).toBeLessThanOrEqual(alerts)
  },
}

/** A send still running when its dialog is cancelled leaves a dialog opened since then alone when it ends. */
export const CancelWhileSending: StoryObj = {
  loaders: [() => ({ send: gate() })],
  render: (_args, { loaded }) => <FlowApp sending={loaded.send.until} />,
  name: 'Send (cancelled while sending)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement, loaded }) => {
    const first = await open(canvasElement, 'Send', 'Send invoice')
    await userEvent.selectOptions(await first.findByRole('combobox', { name: 'From' }), 'billing@veldhuis.example')
    await waitFor(() => expect(first.getByRole('button', { name: 'Send' })).toBeEnabled())
    await userEvent.click(first.getByRole('button', { name: 'Send' }))
    await userEvent.click(first.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Send invoice' })).toBeNull())
    const again = await open(canvasElement, 'Send again', 'Send again')
    await again.findByRole('textbox', { name: 'To' })
    loaded.send.open()
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Sent' })).toBeInTheDocument())
    expect(within(document.body).getByRole('dialog', { name: 'Send again' })).toBeVisible()
  },
}

/** A reader whose only button is a flow that its own leading call hides keeps the flow's dialog, and sends. */
export const PrepareAlone: StoryObj = {
  render: () => <FlowApp alone />,
  name: 'Prepare and send (its only button)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Prepare and send' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Send invoice' }))
    await userEvent.selectOptions(await dialog.findByRole('combobox', { name: 'From' }), 'billing@veldhuis.example')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Prepare and send' })).toBeEnabled())
    await userEvent.click(dialog.getByRole('button', { name: 'Prepare and send' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Sent' })).toHaveTextContent('"from":"billing@veldhuis.example"'))
  },
}

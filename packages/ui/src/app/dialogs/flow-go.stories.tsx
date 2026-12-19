import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, spyOn, userEvent, waitFor, within } from 'storybook/test'
import { createClient, createStaticSession } from '@protobase/client'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'
import { goDialogs, goFlows } from './flow-go-domain'

// Flows that go where a call's answer says, and a call that refuses an input with a plain 422 (see flow-go-domain).

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })
const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))
const dialogs = goDialogs(models)

const views = salesViews.map((view) => (view.resource === 'invoices' ? { ...view, actions: [...view.actions, ...goFlows] } : view))

// The app's functions as the server answers them, read by the real client: a payout that refuses any PIN but 1234 with
// a plain 422, a sign-in link, a path of the app and a script URL
const answer = (name: string, body: { pin?: string }) => {
  if (name === 'pay-out') return body.pin === '1234' ? Response.json({ company_id: 2 }) : Response.json({ errors: { pin: 'That PIN is not right' } }, { status: 422 })
  if (name === 'portal-link') return Response.json({ url: 'https://portal.example/s/abc' })
  if (name === 'order-path') return Response.json({ path: '/orders/4' })
  if (name === 'script-link') return Response.json({ url: 'javascript:alert(1)' })
  return Response.json({ type: 'urn:protobase:problem:not-found', title: 'Not found', status: 404 }, { status: 404 })
}
const functions = createClient({
  fetch: async (input, init) => answer(decodeURIComponent(String(input).split('/functions/')[1] ?? ''), JSON.parse(String(init?.body ?? '{}'))),
}).invoke

const GoApp = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views, rows: salesRows, dialogs }).client
    return { ...base, invoke: functions } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices/7" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'Record page/Flow dialogs/Go and input errors', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const press = async (canvasElement: HTMLElement, label: string) => userEvent.click(await within(canvasElement).findByRole('button', { name: label }))

/** A wrong PIN shows under PIN and keeps the dialog open; the right one pays out and goes to the company the call names. */
export const PinRefused: StoryObj = {
  render: () => <GoApp />,
  name: 'Pay out (PIN refused, then goes)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'Pay out')
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Confirm with your PIN' }))
    const pin = dialog.getByRole('textbox', { name: 'PIN' })
    await userEvent.type(pin, '0000')
    await userEvent.click(dialog.getByRole('button', { name: 'Pay out' }))
    await waitFor(() => expect(pin).toHaveAccessibleDescription('That PIN is not right'))
    expect(pin).toHaveAttribute('aria-invalid', 'true')
    expect(within(document.body).getByRole('dialog', { name: 'Confirm with your PIN' })).toBeVisible()
    await userEvent.clear(pin)
    await userEvent.type(pin, '1234')
    await userEvent.click(dialog.getByRole('button', { name: 'Pay out' }))
    expect(await within(canvasElement).findByRole('heading', { name: 'Brandt Logistik', level: 1 })).toBeVisible()
    expect(within(document.body).queryByRole('dialog', { name: 'Confirm with your PIN' })).toBeNull()
  },
}

/** A sign-in link the call answers opens in a new tab that gets neither the app's window nor its address. */
export const OpenPortal: StoryObj = {
  render: () => <GoApp />,
  name: 'Open portal (new tab)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const opened = spyOn(window, 'open').mockImplementation(() => null)
    await press(canvasElement, 'Open portal')
    await waitFor(() => expect(opened).toHaveBeenCalledWith('https://portal.example/s/abc', '_blank', 'noopener,noreferrer'))
    opened.mockRestore()
  },
}

/** A path of the app the call answers opens there, in the app. */
export const OpenOrder: StoryObj = {
  render: () => <GoApp />,
  name: 'Open its order (a path of the app)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'Open its order')
    expect(await within(canvasElement).findByRole('heading', { name: 'SO-2044', level: 1 })).toBeVisible()
  },
}

/** A place that is no https: or mailto: URL nor a path of the app is refused, and nothing opens. */
export const OpenScript: StoryObj = {
  render: () => <GoApp />,
  name: 'Open script (refused)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const opened = spyOn(window, 'open').mockImplementation(() => null)
    await press(canvasElement, 'Open script')
    await waitFor(() => expect(within(document.body).getByText('It would go to a place that is no https: or mailto: address or page of the app, so it did not go.')).toBeVisible())
    expect(opened).not.toHaveBeenCalled()
    expect(within(canvasElement).getByRole('heading', { name: 'INV-1107', level: 1 })).toBeVisible()
    opened.mockRestore()
  },
}

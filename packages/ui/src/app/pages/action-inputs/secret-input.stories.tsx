import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createClient, createStaticSession } from '@protobase/client'
import { Dialog, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import type { ActionModel, ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../guide/sales-domain'

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })
const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))

// Connect carrier asks for the carrier's API key in a flow's dialog, whose button posts it to the API function
const connectTree = dialog(
  'connect_carrier',
  Dialog({ title: 'Connect carrier', children: [Input({ name: 'api_key', type: 'secret', label: 'API key', required: true, help: 'From the carrier’s settings page.' })] }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'connect_carrier', resource: 'orders', tree: connectTree, reads: compileReadPlan(connectTree, { models, root: 'orders' }).plan }]

const connectCarrier: ActionModel = {
  name: 'connectCarrier',
  label: 'Connect carrier',
  icon: 'key',
  bulk: false,
  run: { kind: 'flow', steps: [{ dialog: 'connect_carrier' }, { call: 'connect-carrier', body: { id: '{{id}}', api_key: '{{@form.api_key}}' } }] },
}

const views: ViewModel[] = salesViews.map((view) => (view.resource === 'orders' ? { ...view, actions: [...view.actions, connectCarrier] } : view))

const viewports = {
  phone390: { name: 'Phone 390', styles: { width: '390px', height: '844px' }, type: 'mobile' },
  desktop1280: { name: 'Desktop 1280', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
} as const

/** Whether the function got the right key; it keeps the key only to compare it, and the page never shows it. */
let matched: boolean | undefined

// The function as the server answers it, read by the real client: a key that is not the carrier's is refused under its input
const answer = (body: { api_key?: string }) => {
  matched = body.api_key === 'sk-story-1234'
  return matched ? Response.json({ connected: true }) : Response.json({ errors: { api_key: `The carrier does not know ${String(body.api_key)}` } }, { status: 422 })
}
const functions = createClient({ fetch: async (_input, init) => answer(JSON.parse(String(init?.body ?? '{}'))) }).invoke

const SecretApp = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views, rows: salesRows, dialogs }).client
    return { ...base, invoke: functions } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/orders/1" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'Record page/Secret input', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const open: StoryObj['play'] = async ({ canvasElement }) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Connect carrier' }))
}

export const Phone: StoryObj = { render: () => <SecretApp />, globals: { viewport: { value: 'phone390' } }, play: open }

export const Desktop: StoryObj = { render: () => <SecretApp />, globals: { viewport: { value: 'desktop1280' } }, play: open }

export const Checks: StoryObj = {
  render: () => <SecretApp />,
  name: 'Secret input (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    matched = undefined
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect carrier' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Connect carrier' }))
    const field = dialog.getByRole('textbox', { name: 'API key' })
    expect(field).toHaveAttribute('autocomplete', 'off')
    // A wrong key is refused under the input, and the value is never drawn as text on the page
    await userEvent.type(field, 'sk-wrong-9876')
    expect(document.body.textContent).not.toContain('sk-wrong-9876')
    await userEvent.click(dialog.getByRole('button', { name: 'Connect carrier' }))
    // The refusal repeats the key, which shows as discs
    expect(await dialog.findByText('The carrier does not know ••••••')).toBeVisible()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(matched).toBe(false)
    expect(document.body.textContent).not.toContain('sk-wrong-9876')
    // The right key reaches the function, and the dialog closes
    await userEvent.clear(field)
    await userEvent.type(field, 'sk-story-1234')
    expect(document.body.textContent).not.toContain('sk-story-1234')
    await userEvent.click(dialog.getByRole('button', { name: 'Connect carrier' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Connect carrier' })).toBeNull())
    expect(matched).toBe(true)
  },
}

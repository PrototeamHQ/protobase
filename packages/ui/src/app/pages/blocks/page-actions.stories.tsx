import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Card, CopyButton, Dialog, FieldItems, FunctionData, Input, Page, RecordRepeater, Row, TextField, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Composed pages/Page actions on function rows', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A workspace's network page: its devices come from one call to the platform's function, each row with its own Rename
// and Revoke, and Approve on those waiting; a new auth key is shown once, in the dialog after the call that made it

const row = Row({ className: 'items-center gap-2', children: [TextField({ source: 'name' }), Action({ name: 'rename' }), Action({ name: 'revoke', variant: 'danger' }), Action({ name: 'approve', variant: 'primary' })] })

const network = page(
  'network',
  Page({
    title: 'Network',
    children: Card({
      title: 'Devices',
      actions: Action({ name: 'new_key' }),
      children: FunctionData({ name: 'network', function: 'network-devices', children: FieldItems({ source: 'devices', children: RecordRepeater({ children: row }) }) }),
    }),
  }),
  {
    actions: (a) => [
      a.flow('rename', { label: 'Rename', steps: [{ dialog: 'rename_device' }, { call: 'rename-device', body: { id: '{{id}}', name: '{{@form.name}}' } }] }),
      a.flow('revoke', { label: 'Revoke', steps: [{ call: 'revoke-device', body: { id: '{{id}}' } }] }),
      a.flow('approve', { label: 'Approve', when: "status = 'pending'", steps: [{ call: 'approve-device', body: { id: '{{id}}' } }] }),
      a.flow('new_key', { label: 'New auth key', steps: [{ call: 'create-key', name: 'created' }, { dialog: 'key_created' }] }),
    ],
  },
).toModel()

const dialogOf = (tree: LayoutNode, data: string[] = []): DialogModel => ({ name: '', tree, reads: compileReadPlan(tree, { models: {}, data }).plan })
const dialogs = [
  // It opens on the row its button sits in, which its title and its input's starting value read
  { ...dialogOf(dialog('rename_device', Dialog({ title: 'Rename {{name}}', children: Input({ name: 'name', label: 'Name', required: true, defaultValue: '{{name}}' }) })).toModel().tree), name: 'rename_device' },
  { ...dialogOf(dialog('key_created', Dialog({ title: 'Your new key', description: 'Copy it now: it is not shown again.', children: CopyButton({ value: '{{@data.created.key}}', label: 'Copy the key' }) })).toModel().tree, ['created']), name: 'key_created' },
]

/** What each call posted, in order. */
const posts: Array<{ name: string; body: unknown }> = []

const Network = () => {
  const [client] = useState(() => {
    const devices = [
      { id: 'd1', name: 'laptop', status: 'approved' },
      { id: 'd2', name: 'phone', status: 'pending' },
    ]
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...network, reads: compileReadPlan(network.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'network-devices') return { devices: devices.map((device) => ({ ...device })) }
      posts.push({ name, body: options?.body })
      const target = devices.find((device) => device.id === (options?.body as { id?: string } | undefined)?.id)
      if (name === 'rename-device' && target) target.name = String((options?.body as { name: string }).name)
      if (name === 'approve-device' && target) target.status = 'approved'
      if (name === 'create-key') return { key: 'tskey-auth-once' }
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/network" />
    </div>
  )
}

/** Each row's actions run on its device, Approve only where it waits, and the page reads the rows again after each. */
export const Devices: StoryObj = {
  name: 'Devices (checks)',
  render: () => <Network />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    posts.length = 0
    const canvas = within(canvasElement)
    await waitFor(async () => expect(await canvas.findByText('laptop')).toBeVisible())
    expect(canvas.getAllByRole('button', { name: 'Rename' })).toHaveLength(2)
    expect(canvas.getAllByRole('button', { name: 'Approve' })).toHaveLength(1)
    await userEvent.click(canvas.getAllByRole('button', { name: 'Rename' })[1]!)
    const form = within(await within(document.body).findByRole('dialog', { name: 'Rename phone' }))
    const name = form.getByRole('textbox', { name: 'Name' })
    expect(name).toHaveValue('phone')
    await userEvent.clear(name)
    await userEvent.type(name, 'work phone')
    await userEvent.click(form.getByRole('button', { name: 'Rename' }))
    await waitFor(async () => expect(await canvas.findByText('work phone')).toBeVisible())
    expect(posts).toEqual([{ name: 'rename-device', body: { id: 'd2', name: 'work phone' } }])
    await userEvent.click(canvas.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Approve' })).toBeNull())
    expect(posts.at(-1)).toEqual({ name: 'approve-device', body: { id: 'd2' } })
  },
}

/** A new key shows once, in the dialog after the call that made it, with Close alone. */
export const NewKey: StoryObj = {
  name: 'A new key, shown once (checks)',
  render: () => <Network />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'New auth key' }))
    const shown = within(await within(document.body).findByRole('dialog', { name: 'Your new key' }))
    expect(shown.getByRole('button', { name: 'Copy the key' })).toBeVisible()
    expect(shown.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0)
  },
}

/** On a phone each row keeps its buttons, wrapping under the name. */
export const DevicesOnPhone: StoryObj = { ...Devices, name: 'Devices on a phone (checks)', globals: { viewport: { value: 'mobile360' } }, tags: ['play', 'phone'] }

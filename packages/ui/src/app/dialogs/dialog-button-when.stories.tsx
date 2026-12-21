import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Dialog, FunctionData, Input, Page, Select, Show, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// Move to another server: when no other server can take the app, a sentence takes the whole form's place and the dialog
// has Close alone; with servers, it asks which and why, with Move

const meta = { title: 'Composed pages/A dialog whose button depends on a read', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const staff = page('staff', Page({ title: 'Staff', children: Action({ name: 'move' }) }), {
  actions: (a) => [a.flow('move', { label: 'Move', steps: [{ dialog: 'move' }, { call: 'move', body: { to: '{{@form.server}}' } }] })],
}).toModel()

const move = dialog(
  'move',
  Dialog({
    title: 'Move to another server',
    button: '@data.servers.any = true',
    children: FunctionData({
      name: 'servers',
      function: 'servers',
      children: [
        Show({ when: '@data.servers.any = false', children: Text({ children: 'Central knows no other server to move the app to.' }) }),
        Show({ when: '@data.servers.any = true', children: [Select({ name: 'server', label: 'Server', choices: '{{@data.servers.list}}' }), Input({ name: 'reason', label: 'Reason' })] }),
      ],
    }),
  }),
).toModel()
const dialogs: DialogModel[] = [{ ...move, reads: compileReadPlan(move.tree as LayoutNode, { models: {} }).plan }]

const Staff = ({ servers }: { servers: Array<{ id: string; name: string }> }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...staff, reads: compileReadPlan(staff.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string, _options?: InvokeOptions) => (name === 'servers' ? { any: servers.length > 0, list: servers } : { ok: true })
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/staff" />
    </div>
  )
}

export const NoServer: StoryObj = {
  name: 'With no other server, a sentence and Close alone (checks)',
  render: () => <Staff servers={[]} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Move' }))
    const body = within(await within(document.body).findByRole('dialog'))
    expect(await body.findByText('Central knows no other server to move the app to.')).toBeVisible()
    expect(body.queryByRole('combobox')).toBeNull()
    expect(body.queryByRole('textbox', { name: 'Reason' })).toBeNull()
    // Close alone, beside the sheet's own close on a phone
    expect(body.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0)
    expect(body.queryByRole('button', { name: 'Move' })).toBeNull()
    expect(body.queryByRole('button', { name: 'Cancel' })).toBeNull()
  },
}

export const WithServers: StoryObj = {
  name: 'With servers, the form and Move beside Cancel (checks)',
  render: () => <Staff servers={[{ id: 'eu2', name: 'eu2' }]} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Move' }))
    const body = within(await within(document.body).findByRole('dialog'))
    expect(await body.findByRole('combobox', { name: 'Server' })).toBeVisible()
    expect(body.getByRole('button', { name: 'Move' })).toBeVisible()
    expect(body.getByRole('button', { name: 'Cancel' })).toBeVisible()
  },
}

export const NoServerOnAPhone: StoryObj = { ...NoServer, name: 'With no other server, on a phone', tags: ['play', 'phone'] }

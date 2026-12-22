import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Card, ChipField, DataColumn, DataTable, FieldItems, FunctionData, Page, TextField, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Composed pages/A function’s rows as a table', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The network page's devices, from one call, as a table with each row's own Revoke
const network = page(
  'network',
  Page({
    title: 'Network',
    children: Card({
      title: 'Devices',
      children: FunctionData({
        name: 'network',
        function: 'network-devices',
        children: FieldItems({
          source: 'devices',
          children: DataTable({
            children: [
              DataColumn({ label: 'Name', children: TextField({ source: 'name' }) }),
              DataColumn({ label: 'Address', children: TextField({ source: 'address' }) }),
              DataColumn({ label: 'Status', children: ChipField({ source: 'status' }) }),
              DataColumn({ label: 'Actions', children: Action({ name: 'revoke', label: 'Revoke {{name}}' }) }),
            ],
          }),
        }),
      }),
    }),
  }),
  { actions: (a) => [a.flow('revoke', { label: 'Revoke', steps: [{ call: 'revoke-device', body: { id: '{{id}}' } }] })] },
).toModel()

const Network = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...network, reads: compileReadPlan(network.tree, { models: {} }).plan }] }).client
    const invoke = async (name: string) =>
      name === 'network-devices'
        ? { devices: [{ id: 'd1', name: 'laptop', address: '100.64.0.1', status: 'online' }, { id: 'd2', name: 'phone', address: '100.64.0.2', status: 'offline' }] }
        : { ok: true }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/network" />
    </div>
  )
}

export const Table: StoryObj = {
  name: 'Devices as a table (checks)',
  render: () => <Network />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const table = await canvas.findByRole('table')
    await waitFor(() => expect(table).toBeVisible())
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Name', 'Address', 'Status', 'Actions'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[1]!).getByRole('cell', { name: '100.64.0.2' })).toBeVisible()
    expect(within(rows[0]!).getByRole('button', { name: 'Revoke laptop' })).toBeVisible()
  },
}

export const OnAPhone: StoryObj = {
  name: 'Devices on a phone (checks)',
  render: () => <Network />,
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('100.64.0.1')).toBeVisible())
    expect(canvas.queryByRole('table')).toBeNull()
    expect(canvas.getAllByText('Address')).toHaveLength(2)
  },
}

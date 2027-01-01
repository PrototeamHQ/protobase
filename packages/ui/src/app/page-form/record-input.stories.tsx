import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type Client } from '@protobase/client'
import { Answered, Form, Input, page, Page, RecordInput } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form picks records', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A storage pool added on the hosts picked from many, by searching them, one operation for each
const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable() })
  .primaryKey((r) => r.id)
const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly().filterable().sortable(), kind: f.text(), host_id: f.relation('hosts'), name: f.text() })
  .primaryKey((r) => r.id)

const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: { one: 'Add storage pool', other: 'Add to # hosts' },
      create: 'operations',
      each: 'host_ids',
      body: { kind: 'storage.pool_add', host_id: '{{@form.host_ids}}', name: '{{@form.name}}' },
      children: [Input({ name: 'name', label: 'Name', required: true }), RecordInput({ name: 'host_ids', label: 'Hosts', resource: 'hosts', multiple: true, required: true }), Answered({ title: 'Asked the hosts' })],
    }),
  }),
)

// A note on one host or several, of those the reader's role lets them change
const addNote = page(
  'add-note',
  Page({
    title: 'Add note',
    children: Form({
      submit: 'Add note',
      call: 'add-note',
      children: [RecordInput({ name: 'host', label: 'Host', resource: 'hosts', can: 'update' }), RecordInput({ name: 'others', label: 'Others', resource: 'hosts', can: 'update', multiple: true })],
    }),
  }),
)

const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `rack-${index + 1}` }))

// A server where that is the first two hosts
const changesTwo = (client: Client) =>
  ({
    ...client,
    list: async (name: string, params?: { can?: string }) => {
      const read = await client.list(name, params)
      return params?.can === 'update' ? { ...read, items: read.items.slice(0, 2), nextPageToken: undefined } : read
    },
  }) as Client

const Lab = ({ onSaved, at = '/add-pool' }: { onSaved?: (row: Record<string, unknown>) => void; at?: string }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [hosts.toModel(), operations.toModel()],
      views: [view<typeof hosts>('hosts').toModel(), view<typeof operations>('operations').toModel()],
      pages: [addPool.toModel(), addNote.toModel()],
      rows: { hosts: rows, operations: [] },
      ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }),
    }),
  )
  const [client] = useState(() => changesTwo(api.client))
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={at} workspace="Ana's lab" />
    </div>
  )
}

export const Picks: StoryObj = { name: 'Hosts picked by searching', render: () => <Lab /> }

let saved: Record<string, unknown>[] = []

export const PicksChecks: StoryObj = {
  name: 'Hosts picked by searching (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => saved.push(row)} />,
  play: async ({ canvasElement }) => {
    saved = []
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'fast')
    const search = canvas.getByRole('combobox', { name: /Hosts/ })
    await userEvent.type(search, 'rack-2')
    await userEvent.click(await within(document.body).findByRole('option', { name: 'rack-27' }))
    await userEvent.click(await within(document.body).findByRole('option', { name: 'rack-2' }))
    await userEvent.keyboard('{Escape}')
    expect(await canvas.findByRole('button', { name: 'Add to 2 hosts' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Add to 2 hosts' }))
    expect(await canvas.findByRole('heading', { name: 'Asked the hosts' })).toBeVisible()
    await waitFor(() => expect(saved.map((row) => row.host_id).sort()).toEqual([2, 27]))
  },
}

export const OffersByRoleChecks: StoryObj = {
  name: 'Only what the role allows (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab at="/add-note" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const name of ['Host', 'Others']) {
      await userEvent.click(await canvas.findByRole('combobox', { name }))
      await waitFor(() => expect(within(document.body).getAllByRole('option').map((option) => option.textContent)).toEqual(['rack-1', 'rack-2']))
      await userEvent.keyboard('{Escape}')
    }
  },
}

export const OnAPhone: StoryObj = { ...PicksChecks, name: 'On a phone', tags: ['play', 'phone'] }

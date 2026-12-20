import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Answered, Checklist, Form, Input, page, Page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form links what it made', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A storage pool asked of two hosts: the screen after links each operation and the host it runs on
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
      submit: 'Add',
      create: 'operations',
      each: 'host_ids',
      madeWith: 'host_id',
      body: { kind: 'Add storage pool', host_id: '{{@form.host_ids}}', name: '{{@form.name}}' },
      children: [Input({ name: 'name', label: 'Name', required: true }), Checklist({ name: 'host_ids', label: 'Hosts', required: true, choices: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }] }), Answered({ title: 'Asked' })],
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() =>
    fakeApi({
      resources: [hosts.toModel(), operations.toModel()],
      views: [view<typeof hosts>('hosts').title((r) => r.name).toModel(), view<typeof operations>('operations').title((r) => r.kind).toModel()],
      pages: [addPool.toModel()],
      rows: { hosts: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }], operations: [] },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/add-pool" workspace="Ana's lab" />
    </div>
  )
}

export const Links: StoryObj = { name: 'Each operation and its host', render: () => <Lab /> }

export const LinksChecks: StoryObj = {
  ...Links,
  name: 'Each operation and its host (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'fast')
    await userEvent.click(canvas.getByRole('checkbox', { name: 'rack-1' }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'rack-2' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Add' }))
    expect(await canvas.findByRole('heading', { name: 'Asked' })).toBeVisible()
    const host = await canvas.findByRole('link', { name: 'rack-2' })
    expect(host).toHaveAttribute('href', '/hosts/2')
    expect(within(host.closest('ul')!).getAllByRole('link', { name: 'Add storage pool' })).toHaveLength(2)
    expect(host.closest('li')).toHaveTextContent('Add storage pool on rack-2')
  },
}

export const OnAPhone: StoryObj = { ...LinksChecks, name: 'On a phone', tags: ['play', 'phone'] }

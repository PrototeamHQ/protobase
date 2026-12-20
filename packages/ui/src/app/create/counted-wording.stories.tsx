import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { Checklist, CreateCount, CreatePage, FieldInput, Form, Input, page, Page, Section } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Buttons that say how many', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly().filterable().sortable(), kind: f.text(), host_id: f.integer(), name: f.text() })
  .primaryKey((r) => r.id)

// New machines say how many they make, with their own words for a failure and no Cancel
const machinesView = view<typeof machines>('machines').createPage(
  CreatePage({
    submit: { one: 'Create VM', other: 'Create # VMs' },
    errorTitle: 'The VM was not created',
    cancel: false,
    children: Section({ title: 'The VM', columns: 1, children: [FieldInput({ source: 'name' }), CreateCount({ name: 'count', label: 'How many', max: 20, numbered: ['name'] })] }),
  }),
)

const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: { one: 'Add storage pool', other: 'Add to # hosts' },
      create: 'operations',
      each: 'host_ids',
      body: { kind: 'storage.pool_add', host_id: '{{@form.host_ids}}', name: '{{@form.name}}' },
      children: [Input({ name: 'name', label: 'Name', required: true }), Checklist({ name: 'host_ids', label: 'Hosts', required: true, choices: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }] })],
    }),
  }),
)

const Lab = ({ start }: { start: string }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [machines.toModel(), operations.toModel()],
      views: [machinesView.toModel(), view<typeof operations>('operations').toModel()],
      pages: [addPool.toModel()],
      rows: { machines: [], operations: [] },
      beforeWrite: (resource) => {
        if (resource === 'machines') throw new ApiError({ type: 'urn:protobase:problem:conflict', title: 'Conflict', status: 409, detail: 'The host is out of memory' })
      },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={start} workspace="Ana's lab" />
    </div>
  )
}

export const CreateForm: StoryObj = { name: 'A create form', render: () => <Lab start="/machines/new" /> }

export const CreateFormChecks: StoryObj = {
  ...CreateForm,
  name: 'A create form (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('button', { name: 'Create VM' })).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Cancel' })).toBeNull()
    const count = canvas.getByRole('spinbutton', { name: /How many/ })
    await userEvent.clear(count)
    await userEvent.type(count, '3')
    expect(await canvas.findByRole('button', { name: 'Create 3 VMs' })).toBeVisible()
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'web')
    await userEvent.click(canvas.getByRole('button', { name: 'Create 3 VMs' }))
    // The failure's toast slides in, so it is waited for until it shows
    await waitFor(() => expect(canvas.getByText('The VM was not created')).toBeVisible())
  },
}

export const PageForm: StoryObj = { name: 'A page form', render: () => <Lab start="/add-pool" /> }

export const PageFormChecks: StoryObj = {
  ...PageForm,
  name: 'A page form (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'rack-1' }))
    expect(canvas.getByRole('button', { name: 'Add storage pool' })).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'rack-2' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Add to 2 hosts' })).toBeVisible())
  },
}

export const OnAPhone: StoryObj = { ...CreateFormChecks, name: 'On a phone', tags: ['play', 'phone'] }

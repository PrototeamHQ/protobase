import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Checklist, CreatePage, FieldInput, Form, Input, page, Page, Section, Step, Steps } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Answers in the address', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine manager whose New machine form and Add storage pool page keep what is typed in their address
const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable() })
  .primaryKey((r) => r.id)
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), vcpus: f.integer().optional(), password: f.text().optional().sensitive() })
  .primaryKey((r) => r.id)
const pools = resource('storage_pools')
  .table('storage_pools')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly().filterable().sortable(), kind: f.text(), host_id: f.relation('hosts'), name: f.text() })
  .primaryKey((r) => r.id)

const machineForm = CreatePage({
  keepAnswers: true,
  children: Steps({
    children: [
      Step({ name: 'machine', label: 'The machine', children: Section({ title: 'The machine', children: [FieldInput({ source: 'name' }), FieldInput({ source: 'vcpus', label: 'vCPUs' })] }) }),
      Step({ name: 'access', label: 'Access', children: Section({ title: 'Access', children: FieldInput({ source: 'password' }) }) }),
    ],
  }),
})

const addPool = page(
  'add-storage-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: 'Add',
      create: 'operations',
      each: 'host_ids',
      keepAnswers: true,
      body: { kind: 'storage.pool_add', host_id: '{{@form.host_ids}}', name: '{{@form.name}}' },
      children: [Input({ name: 'name', label: 'Name', required: true }), Checklist({ name: 'host_ids', label: 'Hosts', required: true, choices: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }] })],
    }),
  }),
)

const Lab = ({ start }: { start: string }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [hosts.toModel(), machines.toModel(), pools.toModel(), operations.toModel()],
      views: [view<typeof hosts>('hosts').toModel(), view<typeof machines>('machines').createPage(machineForm).toModel(), view<typeof pools>('storage_pools').create({ page: 'add-storage-pool' }).toModel(), view<typeof operations>('operations').toModel()],
      pages: [addPool.toModel()],
      rows: { hosts: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }], machines: [], storage_pools: [], operations: [] },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={start} workspace="Ana's lab" />
    </div>
  )
}

export const CreateForm: StoryObj = { name: 'A create form keeps what is typed', render: () => <Lab start="/machines/new?name=web" /> }

export const CreateFormChecks: StoryObj = {
  ...CreateForm,
  name: 'A create form keeps what is typed (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // It starts from the address, and what is typed goes there too, so the step links carry it
    expect(await canvas.findByDisplayValue('web')).toBeVisible()
    await userEvent.type(canvas.getByRole('textbox', { name: /vCPUs/ }), '4')
    await waitFor(() => expect(canvas.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/machines/new/access?name=web&vcpus=4'))
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    // A sensitive field's value never goes into the address, and the form was not started again
    await userEvent.type(await canvas.findByLabelText('Password', { selector: 'input' }), 'k3f9-tq8w')
    await userEvent.click(canvas.getByRole('link', { name: 'Back' }))
    expect(await canvas.findByDisplayValue('4')).toBeVisible()
    expect(canvas.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/machines/new/access?name=web&vcpus=4')
  },
}

export const PageForm: StoryObj = { name: 'A page form starts from its address', render: () => <Lab start="/storage_pools/new?name=fast&host_ids=2" /> }

export const PageFormChecks: StoryObj = {
  ...PageForm,
  name: 'A page form starts from its address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Add storage pool' })).toBeVisible()
    expect(canvas.getByDisplayValue('fast')).toBeVisible()
    expect(canvas.getByRole('checkbox', { name: 'rack-2' })).toBeChecked()
    expect(canvas.getByRole('checkbox', { name: 'rack-1' })).not.toBeChecked()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type ResourcePermissions } from '@protobase/client'
import { f, l, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Actions/Create', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const vms = resource('vms')
  .table('vms')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), status: f.enum(['running', 'stopped']), host_id: f.integer() })
  .primaryKey((r) => r.id)

const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly().filterable().sortable(), kind: f.text(), vm_id: f.relation('vms').filterable(), host_id: f.integer(), note: f.text().optional(), inputs: f.json().optional() })
  .primaryKey((r) => r.id)

// A VM is started, or noted, by creating an operation for it, which its page lists
const vmsView = view<typeof vms>('vms')
  .title((r) => r.name)
  .names({ singular: 'VM', plural: 'VMs' })
  .recordMode('read')
  .layout((r) => [l.section('VM', [r.name, r.status]), l.related('Operations', { resource: 'operations', field: 'vm_id', columns: ['kind', 'note'] })])
  .actions((a) => [
    a.create('start', { label: 'Start', icon: 'play', when: "status = 'stopped'", resource: 'operations', values: { kind: 'vm.start', vm_id: '{{id}}', host_id: '{{host_id}}' }, bulk: true }),
    a.create('restart', { label: 'Restart', icon: 'restart', when: "status = 'running'", resource: 'operations', values: { kind: 'vm.restart', vm_id: '{{id}}', host_id: '{{host_id}}' }, open: true }),
    a.create('note', { label: 'Add note', resource: 'operations', inputs: (i) => [i.text('note', { label: 'Note' })], values: { kind: 'vm.note', vm_id: '{{id}}', host_id: '{{host_id}}', note: '{{@form.note}}' } }),
    a.create('add_disk', {
      label: 'Add disk',
      resource: 'operations',
      inputs: (i) => [i.text('name', { label: 'Name' }), i.integer('capacity_gib', { label: 'Size in GiB' })],
      values: { kind: 'vm.add_disk', vm_id: '{{id}}', host_id: '{{host_id}}', inputs: { name: '{{@form.name}}', capacity_gib: '{{@form.capacity_gib}}' } },
    }),
  ])

// The server's refusal of a disk, each error naming the input that filled the key of `inputs` it is about
const refuseDisk = (resource: string, row: Record<string, unknown>) => {
  if (resource !== 'operations' || row.kind !== 'vm.add_disk') return
  throw new ApiError({
    type: 'urn:protobase:problem:invalid-record',
    title: 'Bad Request',
    status: 400,
    detail: 'The request body is invalid: inputs: A disk name ends in .qcow2',
    errors: [
      { field: 'inputs', path: ['name'], code: 'invalid-record', message: 'A disk name ends in .qcow2', input: 'name' },
      { field: 'inputs', path: ['capacity_gib'], code: 'invalid-record', message: 'Give a whole number of GiB from 1 to 65536', input: 'capacity_gib' },
    ],
  })
}

const rows = {
  vms: [
    { id: 1, name: 'web-1', status: 'running', host_id: 4 },
    { id: 2, name: 'db-1', status: 'stopped', host_id: 4 },
  ],
  operations: [],
}
const permissions: Record<string, ResourcePermissions> = {
  vms: { read: true, create: false, update: false, delete: false, conditional: [] },
  operations: { read: true, create: true, update: false, delete: false, conditional: [] },
}

const Vms = ({ url }: { url: string }) => {
  const [api] = useState(() => fakeApi({ resources: [vms.toModel(), operations.toModel()], views: [vmsView.toModel()], rows: structuredClone(rows), permissions, beforeWrite: refuseDisk }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={url} />
    </div>
  )
}

const related = async (canvasElement: HTMLElement) => within((await within(canvasElement).findByRole('heading', { name: 'Operations' })).closest('section')!)

export const FromTheRail: StoryObj = {
  tags: ['play'],
  render: () => <Vms url="/vms/2" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Start' }))
    expect(await canvas.findByText('Start: done')).toBeInTheDocument()
    const list = await related(canvasElement)
    await waitFor(() => expect(list.getByText('vm.start')).toBeInTheDocument())
  },
}

export const AsksItsInputs: StoryObj = {
  tags: ['play'],
  render: () => <Vms url="/vms/1" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // A running VM is not started again
    await canvas.findByRole('button', { name: 'Add note' })
    expect(canvas.queryByRole('button', { name: 'Start' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Add note' }))
    const dialog = await within(document.body).findByRole('dialog', { name: 'Add note' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Note' }), 'Disk swapped')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add note' }))
    expect(await canvas.findByText('Add note: done')).toBeInTheDocument()
    const list = await related(canvasElement)
    await waitFor(() => expect(list.getByText('Disk swapped')).toBeInTheDocument())
  },
}

export const RefusalUnderItsInputs: StoryObj = {
  tags: ['play'],
  render: () => <Vms url="/vms/1" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Add disk' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Add disk' }))
    await userEvent.type(dialog.getByRole('textbox', { name: 'Name' }), 'root')
    await userEvent.type(dialog.getByRole('textbox', { name: 'Size in GiB' }), '0')
    await userEvent.click(dialog.getByRole('button', { name: 'Add disk' }))
    // Each message shows under the input that filled the refused key, and the dialog stays open
    expect(await dialog.findByText('A disk name ends in .qcow2')).toBeInTheDocument()
    expect(dialog.getByText('Give a whole number of GiB from 1 to 65536')).toBeInTheDocument()
    expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAttribute('aria-invalid', 'true')
  },
}

export const OpensWhatItMade: StoryObj = {
  tags: ['play'],
  render: () => <Vms url="/vms/1" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Restart' }))
    expect(await canvas.findByText('Restart: done')).toBeInTheDocument()
    // The operation's own page opens, which has no operations list of its own
    expect(await canvas.findByRole('heading', { name: 'vm.restart' })).toBeInTheDocument()
    expect(canvas.queryByRole('heading', { name: 'Operations' })).toBeNull()
  },
}

export const FromTheListSelection: StoryObj = {
  tags: ['play'],
  render: () => <Vms url="/vms" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    await canvas.findByText('db-1')
    const menus = canvas.getAllByRole('button', { name: 'Row actions' })
    await userEvent.click(menus[1]!)
    expect(await page.findByRole('menuitem', { name: 'Start' })).toBeEnabled()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Select row 1' }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Select row 2' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Start (1)' }))
    expect(await canvas.findByText('Start: done on 1, skipped 1 it does not apply to')).toBeInTheDocument()
  },
}

export const OnAPhone: StoryObj = {
  tags: ['play', 'phone'],
  render: () => <Vms url="/vms/2" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // On a phone the record's actions sit in the top bar's menu
    await userEvent.click(await canvas.findByRole('button', { name: 'Record actions' }))
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Start' }))
    expect(await canvas.findByText('Start: done')).toBeInTheDocument()
  },
}

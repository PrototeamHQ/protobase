import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, FunctionData, Input, ItemsInput, page, Page, Select } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form of items in items', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A VM from an export file, ticked by itself, each of its NICs asked which network it joins, in the words of its MAC
const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), nics: f.json().optional() })
  .primaryKey((r) => r.id)

const file = { vms: [{ id: 'vm-1', source_name: 'web', nics: [{ mac: '52:54:00:aa:01', vlan: 'none' }, { mac: '52:54:00:aa:02', vlan: '20' }] }] }

const importFile = page(
  'import-file',
  Page({
    title: 'Import from a file',
    children: Form({
      submit: 'Import VM',
      create: 'vm_imports',
      each: 'vms',
      body: { name: '{{@form.vms.name}}', nics: '{{@form.vms.nics}}' },
      children: FunctionData({ name: 'file', function: 'read_file', children: ItemsInput({
        name: 'vms',
        label: 'VMs',
        items: '{{@data.file.vms}}',
        ticked: true,
        heading: '{{source_name}}',
        children: [
          Input({ name: 'name', label: 'Name', defaultValue: '{{source_name}}', required: true }),
          ItemsInput({
            name: 'nics',
            label: 'NICs',
            items: '{{nics}}',
            pick: false,
            children: Select({ name: 'network', label: 'NIC {{mac}}', help: 'Keeps its MAC, {{mac}}, and VLAN {{vlan}}.', required: true, choices: ['lan', 'dmz'] }),
          }),
        ],
      }) }),
    }),
  }),
)

const Lab = ({ onSaved }: { onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => {
    const base = fakeApi({
      resources: [imports.toModel()],
      views: [view<typeof imports>('vm_imports').toModel()],
      pages: [importFile.toModel()],
      rows: { vm_imports: [] },
      ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }),
    })
    const invoke = async (name: string, options?: InvokeOptions) => (name === 'read_file' ? file : base.client.invoke(name, options))
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-file" workspace="Ana's lab" />
    </div>
  )
}

export const Nested: StoryObj = { name: 'Each NIC of a VM asks its network', render: () => <Lab /> }

let saved: Record<string, unknown> | undefined

export const NestedChecks: StoryObj = {
  name: 'Each NIC of a VM asks its network (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => (saved = row)} />,
  play: async ({ canvasElement }) => {
    saved = undefined
    const canvas = within(canvasElement)
    // The file's one VM is ticked by itself; each NIC is asked in the words of its MAC, with no box to tick
    const first = await canvas.findByRole('combobox', { name: /NIC 52:54:00:aa:01/ })
    expect(canvas.getByText('Keeps its MAC, 52:54:00:aa:02, and VLAN 20.')).toBeVisible()
    expect(canvas.getAllByRole('button', { name: 'Yes' })).toHaveLength(1)
    await userEvent.selectOptions(first, 'lan')
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: /NIC 52:54:00:aa:02/ }), 'dmz')
    await userEvent.click(canvas.getByRole('button', { name: 'Import VM' }))
    await waitFor(() => expect(saved).toMatchObject({ name: 'web', nics: [{ mac: '52:54:00:aa:01', vlan: 'none', network: 'lan' }, { mac: '52:54:00:aa:02', vlan: '20', network: 'dmz' }] }))
  },
}

export const OnAPhone: StoryObj = { ...NestedChecks, name: 'On a phone', tags: ['play', 'phone'] }

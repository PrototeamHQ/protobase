import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, Input, ItemsInput, page, Page, Segmented } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form of items from a host', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// The VMs of the host chosen above them: another host's are other VMs, which start unticked and unnamed
const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), source_id: f.text() })
  .primaryKey((r) => r.id)

const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: 'Import',
      create: 'vm_imports',
      each: 'vms',
      body: { name: '{{@form.vms.name}}', source_id: '{{@form.vms.id}}' },
      children: [
        Segmented({ name: 'host', label: 'Host', choices: [{ id: 'a', name: 'Host A' }, { id: 'b', name: 'Host B' }], defaultValue: 'a' }),
        ItemsInput({
          name: 'vms',
          label: 'VMs',
          items: { function: 'host_vms', query: { host: '{{@form.host}}' } },
          heading: '{{source_name}}',
          tick: 'Import it',
          children: Input({ name: 'name', label: 'Name', defaultValue: '{{source_name}}' }),
        }),
      ],
    }),
  }),
)

const vms: Record<string, Array<{ id: string; source_name: string; power: string }>> = {
  a: [{ id: 'a-1', source_name: 'web', power: 'off' }, { id: 'a-2', source_name: 'db', power: 'on' }],
  b: [{ id: 'b-1', source_name: 'mail', power: 'off' }, { id: 'b-2', source_name: 'dns', power: 'on' }],
}

// The same, every VM taken but those still running, which cannot be imported
const importAll = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: 'Import',
      create: 'vm_imports',
      each: 'vms',
      body: { name: '{{source_name}}', source_id: '{{@form.vms.id}}' },
      children: [
        Segmented({ name: 'host', label: 'Host', choices: [{ id: 'a', name: 'Host A' }, { id: 'b', name: 'Host B' }], defaultValue: 'a' }),
        ItemsInput({ name: 'vms', label: 'VMs', pick: false, items: { function: 'host_vms', query: { host: '{{@form.host}}' } }, heading: '{{source_name}}', blocked: "power = 'on'", blockedText: 'Running' }),
      ],
    }),
  }),
)

const saved: Record<string, unknown>[] = []
const Lab = ({ all = false }: { all?: boolean }) => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [imports.toModel()], views: [view<typeof imports>('vm_imports').toModel()], pages: [(all ? importAll : importVms).toModel()], rows: { vm_imports: [] }, afterWrite: (_resource: string, row: Record<string, unknown>) => void saved.push(row) })
    const invoke = async (name: string, options?: InvokeOptions) => (name === 'host_vms' ? vms[String(options?.query?.host)] ?? [] : base.client.invoke(name, options))
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-vms" workspace="Ana's lab" />
    </div>
  )
}

/** A VM ticked and renamed on one host leaves nothing on the VM in its place on the next. */
export const AnotherHostChecks: StoryObj = {
  name: "Another host's VMs start afresh (checks)",
  tags: ['play', '!dev'],
  render: () => <Lab />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('db')).toBeVisible())
    await userEvent.click(canvas.getAllByRole('button', { name: 'Yes' })[1]!)
    const name = await canvas.findByRole('textbox', { name: /Name/ })
    await userEvent.clear(name)
    await userEvent.type(name, 'db-renamed')
    await userEvent.click(canvas.getByRole('button', { name: 'Host B' }))
    await waitFor(() => expect(canvas.getByText('dns')).toBeVisible())
    expect(canvas.queryByRole('textbox', { name: /Name/ })).toBeNull()
    await userEvent.click(canvas.getAllByRole('button', { name: 'Yes' })[1]!)
    expect(await canvas.findByRole('textbox', { name: /Name/ })).toHaveValue('dns')
  },
}

/** A running VM is never sent, though the list went to another host and back, its rows read from the cache. */
export const BlockedBackChecks: StoryObj = {
  name: 'A running VM is never sent, after another host and back (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab all />,
  play: async ({ canvasElement }) => {
    saved.length = 0
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('db')).toBeVisible())
    await userEvent.click(canvas.getByRole('button', { name: 'Host B' }))
    await waitFor(() => expect(canvas.getByText('dns')).toBeVisible())
    await userEvent.click(canvas.getByRole('button', { name: 'Host A' }))
    await waitFor(() => expect(canvas.getByText('db')).toBeVisible())
    await userEvent.click(canvas.getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(saved.map((row) => row.source_id)).toEqual(['a-1']))
  },
}


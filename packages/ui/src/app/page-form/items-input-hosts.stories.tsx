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

const vms: Record<string, Array<{ id: string; source_name: string }>> = {
  a: [{ id: 'a-1', source_name: 'web' }, { id: 'a-2', source_name: 'db' }],
  b: [{ id: 'b-1', source_name: 'mail' }, { id: 'b-2', source_name: 'dns' }],
}

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [imports.toModel()], views: [view<typeof imports>('vm_imports').toModel()], pages: [importVms.toModel()], rows: { vm_imports: [] } })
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

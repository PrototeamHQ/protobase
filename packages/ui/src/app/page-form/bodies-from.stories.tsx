import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, FunctionData, Input, ItemsInput, page, Page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form whose records a function works out', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Importing VMs: the server works out each import from the VM picked and the answers, such as a default size with a
// note when the source states none, which no body slot could say
const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), vcpus: f.integer(), notes: f.json().optional() })
  .primaryKey((r) => r.id)

const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: { one: 'Import VM', other: 'Import # VMs' },
      create: 'vm_imports',
      each: 'vms',
      bodiesFrom: 'import_records',
      children: FunctionData({ name: 'source', function: 'source_vms', children: ItemsInput({ name: 'vms', label: 'VMs', items: '{{@data.source.vms}}', heading: '{{source_name}}', children: Input({ name: 'name', label: 'Name', defaultValue: '{{source_name}}' }) }) }),
    }),
  }),
)

const asked: unknown[] = []

const importRecords = (body: { items: Array<Record<string, unknown>> }) => ({
  bodies: body.items.map((item) => ({ name: item.name, vcpus: item.vcpus ?? 2, notes: item.vcpus === null ? ['vcpus'] : [] })),
})

const Lab = ({ onSaved }: { onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [imports.toModel()], views: [view<typeof imports>('vm_imports').toModel()], pages: [importVms.toModel()], rows: { vm_imports: [] }, ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }) })
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'source_vms') return { vms: [{ id: 'vm-1', source_name: 'web', vcpus: 4 }, { id: 'vm-2', source_name: 'db', vcpus: null }] }
      if (name === 'import_records') {
        asked.push(options?.body)
        return importRecords(options?.body as { items: Array<Record<string, unknown>> })
      }
      return base.client.invoke(name, options)
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-vms" workspace="Ana's lab" />
    </div>
  )
}

let saved: Record<string, unknown>[] = []

export const WorkedOut: StoryObj = { name: 'Each import worked out on the server', render: () => <Lab /> }

export const WorkedOutChecks: StoryObj = {
  name: 'Each import worked out on the server (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => saved.push(row)} />,
  play: async ({ canvasElement }) => {
    saved = []
    asked.length = 0
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getAllByRole('button', { name: 'Yes' })).toHaveLength(2))
    for (const yes of canvas.getAllByRole('button', { name: 'Yes' })) await userEvent.click(yes)
    await userEvent.click(canvas.getByRole('button', { name: 'Import 2 VMs' }))
    // One call works out both, from the items picked and what was typed for each
    await waitFor(() => expect(saved.map((row) => [row.name, row.vcpus, row.notes])).toEqual([['web', 4, []], ['db', 2, ['vcpus']]]))
    expect(asked).toHaveLength(1)
  },
}

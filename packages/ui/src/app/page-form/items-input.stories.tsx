import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, Input, ItemsInput, page, Page, RecordInput } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form of items', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Importing VMs from another host: each VM listed is ticked or not, gets a name and a network of its own, and one still
// running cannot be imported. The host lists its VMs two at a time.
const networks = resource('networks')
  .table('networks')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable() })
  .primaryKey((r) => r.id)
const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), source_id: f.text(), network_id: f.relation('networks').optional() })
  .primaryKey((r) => r.id)

const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: { one: 'Import VM', other: 'Import # VMs' },
      create: 'vm_imports',
      each: 'vms',
      oneByOne: true,
      body: { name: '{{@form.vms.name}}', source_id: '{{@form.vms.id}}', network_id: '{{@form.vms.network_id}}' },
      children: ItemsInput({
        name: 'vms',
        label: 'VMs',
        required: true,
        items: { function: 'source_vms', body: { session: 's-1' } },
        countText: '{shown} of {total} VMs',
        heading: '{{source_name}}',
        detail: 'Power: {{power}} · Disks: {{disks}}',
        tick: 'Import it',
        blocked: "power = 'on'",
        blockedText: 'Running: stop it on its host to import it.',
        more: 'Show more VMs',
        children: [Input({ name: 'name', label: 'Name', required: true, defaultValue: '{{source_name}}' }), RecordInput({ name: 'network_id', label: 'Network', resource: 'networks' })],
      }),
    }),
  }),
)

const sourceVms = [
  { id: 'vm-1', source_name: 'web', power: 'off', disks: 1 },
  { id: 'vm-2', source_name: 'db', power: 'on', disks: 2 },
  { id: 'vm-3', source_name: 'mail', power: 'off', disks: 1 },
]

const Lab = ({ onSaved }: { onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => {
    const base = fakeApi({
      resources: [networks.toModel(), imports.toModel()],
      views: [view<typeof networks>('networks').toModel(), view<typeof imports>('vm_imports').toModel()],
      pages: [importVms.toModel()],
      rows: { networks: [{ id: 1, name: 'lan' }, { id: 2, name: 'dmz' }], vm_imports: [] },
      ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }),
    })
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name !== 'source_vms') return base.client.invoke(name, options)
      // Read by POST, the session in the body and never in the address
      const sent = (options?.body ?? {}) as { session?: string; page_token?: string }
      if (options?.method !== 'POST' || sent.session !== 's-1' || options?.query !== undefined) throw new Error('the items are read by POST with the session in the body')
      const start = Number(sent.page_token ?? 0)
      return { items: sourceVms.slice(start, start + 2), total: sourceVms.length, ...(start + 2 < sourceVms.length && { next_page_token: String(start + 2) }) }
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-vms" workspace="Ana's lab" />
    </div>
  )
}

export const Items: StoryObj = { name: 'VMs to import, each with its own name', render: () => <Lab /> }

let saved: Record<string, unknown>[] = []

export const ItemsChecks: StoryObj = {
  name: 'VMs to import, each with its own name (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => saved.push(row)} />,
  play: async ({ canvasElement }) => {
    saved = []
    const canvas = within(canvasElement)
    // Two of three listed, the running one with why it cannot be imported
    await waitFor(() => expect(canvas.getByText('web')).toBeVisible())
    expect(canvas.getByText('Running: stop it on its host to import it.')).toBeVisible()
    expect(canvas.getByText('2 of 3 VMs')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Show more VMs' }))
    await waitFor(() => expect(canvas.getByText('mail')).toBeVisible())
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Show more VMs' })).toBeNull())
    // Ticking one shows its own inputs, its name from the source
    const [webYes, mailYes] = canvas.getAllByRole('button', { name: 'Yes' })
    await userEvent.click(webYes!)
    await userEvent.click(mailYes!)
    const names = await canvas.findAllByRole('textbox', { name: /Name/ })
    expect(names.map((box) => (box as HTMLInputElement).value)).toEqual(['web', 'mail'])
    await userEvent.clear(names[1]!)
    await userEvent.type(names[1]!, 'mail-new')
    await userEvent.click(canvas.getByRole('button', { name: 'Import 2 VMs' }))
    await waitFor(() => expect(saved.map((row) => [row.name, row.source_id])).toEqual([['web', 'vm-1'], ['mail-new', 'vm-3']]))
  },
}

export const OnAPhone: StoryObj = { ...ItemsChecks, name: 'On a phone', tags: ['play', 'phone'] }

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { CreatePage, FieldInput, Section, Show, Text } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/A choice of none', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A VM's network is one of its host's, the host's default filled in once a host is picked, or none at all
const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable() })
  .primaryKey((r) => r.id)
const networks = resource('networks')
  .table('networks')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable(), host_id: f.relation('hosts').filterable() })
  .primaryKey((r) => r.id)
const vms = resource('vms')
  .table('vms')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), host_id: f.relation('hosts'), network_id: f.relation('networks').optional() })
  .primaryKey((r) => r.id)
const vmsView = view<typeof vms>('vms')
  .fields((r) => ({ host_id: r.host_id.label('Host'), network_id: r.network_id.label('Network').choices({ filter: 'host_id = {{@form.host_id}}', none: { label: 'No network', detail: 'The VM has no NIC. Add one on its NICs tab.' } }) }))
  .createPage(
    CreatePage({
      defaults: 'vm_defaults',
      defaultsQuery: { host_id: '{{@form.host_id}}' },
      children: Section({
        title: 'The VM',
        columns: 1,
        children: [FieldInput({ source: 'name' }), FieldInput({ source: 'host_id' }), Show({ when: '@form.host_id:*', fallback: Text({ children: 'Pick a host first.' }), children: FieldInput({ source: 'network_id' }) })],
      }),
    }),
  )

const Lab = ({ onSaved }: { onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => {
    const base = fakeApi({
      resources: [hosts.toModel(), networks.toModel(), vms.toModel()],
      views: [view<typeof hosts>('hosts').toModel(), view<typeof networks>('networks').toModel(), vmsView.toModel()],
      rows: { hosts: [{ id: 1, name: 'rack-1' }], networks: [{ id: 5, name: 'lan', host_id: 1 }], vms: [] },
      ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }),
    })
    const invoke = async (name: string, options?: InvokeOptions) => (name === 'vm_defaults' ? (options?.query?.host_id ? { network_id: 5 } : {}) : base.client.invoke(name, options))
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/vms/new" workspace="Ana's lab" />
    </div>
  )
}

export const NoNetwork: StoryObj = { name: 'No network, where the host has a default', render: () => <Lab /> }

let saved: Record<string, unknown> | undefined

export const NoNetworkChecks: StoryObj = {
  name: 'No network, where the host has a default (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => (saved = row)} />,
  play: async ({ canvasElement }) => {
    saved = undefined
    const canvas = within(canvasElement)
    const body = within(document.body)
    expect(await canvas.findByText('Pick a host first.')).toBeVisible()
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'web1')
    await userEvent.click(canvas.getByRole('combobox', { name: /Host/ }))
    await userEvent.click(await body.findByRole('option', { name: 'rack-1' }))
    // The host's default network is filled in; No network is offered first, with what it means
    const network = await canvas.findByRole('combobox', { name: /Network/ })
    await waitFor(() => expect(network).toHaveValue('lan'))
    await userEvent.click(network)
    expect(await body.findByText('The VM has no NIC. Add one on its NICs tab.')).toBeVisible()
    await userEvent.click(body.getByRole('option', { name: /No network/ }))
    await waitFor(() => expect(network).toHaveValue('No network'))
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    await waitFor(() => expect(saved).toMatchObject({ name: 'web1', host_id: 1, network_id: null }))
  },
}

export const OnAPhone: StoryObj = { ...NoNetworkChecks, name: 'On a phone', tags: ['play', 'phone'] }

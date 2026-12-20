import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { CodeBlock, Confirm, Form, FunctionCall, Input, ItemsInput, page, Page, Show } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form in steps of calls', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Importing from a host over SSH: read its key, compare and confirm it, only then send the password, which opens a
// session and is emptied; the session lists the VMs. Another address forgets the key and the session.
const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: { one: 'Import VM', other: 'Import # VMs' },
      create: 'vm_imports',
      each: 'vms',
      submitDisabled: 'NOT @form.valid',
      body: { name: '{{@form.vms.name}}' },
      children: [
        Input({ name: 'address', label: 'Host', required: true, trim: true }),
        FunctionCall({
          name: 'key',
          function: 'read_key',
          label: 'Read its host key',
          needs: ['address'],
          resetOn: ['address'],
          clears: ['key_ok'],
          body: { address: '{{@form.address}}' },
          children: [
            CodeBlock({ source: 'host_key' }),
            Confirm({ name: 'key_ok', label: 'This is the host’s key', required: true }),
            Show({
              when: '@form.key_ok',
              children: [
                Input({ name: 'password', label: 'Password', type: 'secret' }),
                FunctionCall({
                  name: 'session',
                  function: 'connect',
                  label: 'Connect and list its VMs',
                  needs: ['password'],
                  clears: ['password'],
                  resetOn: ['address'],
                  body: { address: '{{@form.address}}', password: '{{@form.password}}', host_key: '{{@data.key.host_key}}' },
                  children: ItemsInput({ name: 'vms', label: 'VMs', required: true, items: { function: 'list_vms', query: { session: '{{@data.session.session}}' } }, heading: '{{name}}', children: Input({ name: 'name', label: 'Name', defaultValue: '{{name}}', required: true }) }),
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  }),
)

const calls: Array<{ name: string; body: unknown }> = []

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [imports.toModel()], views: [view<typeof imports>('vm_imports').toModel()], pages: [importVms.toModel()], rows: { vm_imports: [] } })
    const invoke = async (name: string, options?: InvokeOptions) => {
      calls.push({ name, body: options?.body ?? options?.query })
      if (name === 'read_key') return { host_key: 'SHA256:k3f9tq8wzx2p' }
      if (name === 'connect') return { session: 's-1' }
      if (name === 'list_vms') return { items: [{ id: 'vm-1', name: 'web' }] }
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

export const Steps: StoryObj = { name: 'A key to confirm, then a password', render: () => <Lab /> }

export const StepsChecks: StoryObj = {
  ...Steps,
  name: 'A key to confirm, then a password (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    calls.length = 0
    const canvas = within(canvasElement)
    // Nothing to read until there is a host, and nothing to import until the form is answered
    const read = await canvas.findByRole('button', { name: 'Read its host key' })
    expect(read).toBeDisabled()
    expect(canvas.getByRole('button', { name: 'Import VM' })).toBeDisabled()
    await userEvent.type(canvas.getByRole('textbox', { name: /Host/ }), ' esx1.lab ')
    await userEvent.click(read)
    expect(await canvas.findByText('SHA256:k3f9tq8wzx2p')).toBeVisible()
    expect(canvas.queryByLabelText('Password', { selector: 'input' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'This is the host’s key' }))
    const password = await canvas.findByLabelText('Password', { selector: 'input' })
    const connect = canvas.getByRole('button', { name: 'Connect and list its VMs' })
    expect(connect).toBeDisabled()
    await userEvent.type(password, 'hunter2')
    await userEvent.click(connect)
    // Connected: the password is emptied, and the session lists the VMs
    await waitFor(() => expect(canvas.getByText('web')).toBeVisible())
    expect(canvas.getByLabelText('Password', { selector: 'input' })).toHaveValue('')
    expect(calls.find((call) => call.name === 'connect')?.body).toEqual({ address: 'esx1.lab', password: 'hunter2', host_key: 'SHA256:k3f9tq8wzx2p' })
    await userEvent.click(canvas.getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Import VM' })).toBeEnabled())
    // Another host forgets its key and the session
    await userEvent.type(canvas.getByRole('textbox', { name: /Host/ }), '2')
    await waitFor(() => expect(canvas.queryByText('SHA256:k3f9tq8wzx2p')).toBeNull())
    expect(canvas.queryByText('web')).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...StepsChecks, name: 'On a phone', tags: ['play', 'phone'] }

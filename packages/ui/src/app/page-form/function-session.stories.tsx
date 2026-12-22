import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { Answered, Checklist, Form, FunctionCall, Input, page, Page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form from a session', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const imports = resource('vm_imports')
  .table('vm_imports')
  .fields({ id: f.integer().readOnly().filterable().sortable(), source_vm: f.text(), source_session: f.text() })
  .primaryKey((r) => r.id)

// Importing VMs from another hypervisor: its password opens a session, whose VMs are listed a page at a time, and each
// one ticked becomes an import of its own
const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: 'Import',
      create: 'vm_imports',
      each: 'vms',
      body: { source_vm: '{{@form.vms}}', source_session: '{{@data.session.id}}' },
      children: [
        Input({ name: 'address', label: 'Source host', required: true }),
        Input({ name: 'password', label: 'Root password', type: 'secret', required: true }),
        FunctionCall({
          name: 'session',
          function: 'source_connect',
          label: 'Connect',
          body: { address: '{{@form.address}}', password: '{{@form.password}}' },
          children: Checklist({ name: 'vms', label: 'VMs to import', required: true, choices: { function: 'source_vms', query: { session: '{{@data.session.id}}' } } }),
        }),
        Answered({ title: 'Importing' }),
      ],
    }),
  }),
)

const sent: Array<{ name: string; options?: InvokeOptions }> = []

// The other hypervisor: a session for the right password, and its VMs two at a time
const functions = async (name: string, options?: InvokeOptions) => {
  sent.push({ name, ...(options && { options }) })
  if (name === 'source_connect') {
    const body = options?.body as Record<string, unknown>
    if (body.password !== 'hunter22') throw new ApiError({ type: 'urn:protobase:problem:invalid-input', title: 'Unprocessable Entity', status: 422, detail: 'Not connected', errors: [{ field: 'password', message: `The host refused ${String(body.password)}` }] })
    return { id: 's-1' }
  }
  if (name === 'source_vms') {
    if (options?.query?.session !== 's-1') throw new Error('No session')
    return options.query.page_token === '2' ? { choices: [{ id: 'mail', name: 'mail' }] } : { choices: [{ id: 'web', name: 'web' }, { id: 'db', name: 'db' }], next_page_token: '2' }
  }
  throw new Error(`No function ${name}`)
}

const made: Array<Record<string, unknown>> = []

const Lab = () => {
  const [client] = useState(() => {
    const base = fakeApi({
      resources: [imports.toModel()],
      views: [view<typeof imports>('vm_imports').title((r) => r.source_vm).toModel()],
      pages: [importVms.toModel()],
      rows: { vm_imports: [] },
      permissions: { vm_imports: { read: true, create: true, update: false, delete: false, conditional: [] } },
      afterWrite: (_resource, row) => made.push(row),
    })
    return { ...base.client, invoke: functions } as typeof base.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/import-vms" />
    </div>
  )
}

/** A refused password shows under it; the right one opens a session, its VMs come a page at a time, and each ticked one is imported. */
export const OpensASessionThenImportsEach: StoryObj = {
  tags: ['play'],
  render: () => <Lab />,
  play: async ({ canvasElement }) => {
    sent.length = 0
    made.length = 0
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Source host/ }), 'esx1.lab')
    const password = canvas.getAllByLabelText(/Root password/)[0]!
    await userEvent.type(password, 'wrong')
    await userEvent.click(canvas.getByRole('button', { name: 'Connect' }))
    // The refusal repeats the password, which shows as discs
    expect(await canvas.findByText('The host refused ••••••')).toBeVisible()
    await userEvent.clear(password)
    await userEvent.type(password, 'hunter22')
    await userEvent.click(canvas.getByRole('button', { name: 'Connect' }))
    expect(await canvas.findByRole('checkbox', { name: 'web' })).toBeVisible()
    expect(canvas.queryByRole('checkbox', { name: 'mail' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'More' }))
    expect(await canvas.findByRole('checkbox', { name: 'mail' })).toBeVisible()
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'More' })).toBeNull())
    await userEvent.click(canvas.getByRole('checkbox', { name: 'web' }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'mail' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Import' }))
    expect(await canvas.findByRole('heading', { name: 'Importing' })).toBeVisible()
    await expect(made.map((row) => [row.source_vm, row.source_session])).toEqual([['web', 's-1'], ['mail', 's-1']])
    expect(canvas.getAllByRole('link', { name: /^Open (web|mail)$/ })).toHaveLength(2)
    // The password went to the call that opened the session, and to nothing else
    await expect(sent.filter((call) => JSON.stringify(call.options ?? {}).includes('hunter22')).map((call) => call.name)).toEqual(['source_connect'])
  },
}

export const OnAPhone: StoryObj = { ...OpensASessionThenImportsEach, tags: ['play', 'phone'] }

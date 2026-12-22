import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { CreateCount, CreatePage, FieldInput, Section } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Checked as it is typed', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine's name is a host name, and a fixed address is for one machine: the server checks both as they are typed
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), network: f.enum(['dhcp', 'static']).default('dhcp') })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines')
  .fields((r) => ({ network: r.network.label('Address').valueLabels({ dhcp: 'DHCP', static: 'Fixed address' }) }))
  .createPage(
    CreatePage({
      validate: 'check_machine',
      children: Section({ title: 'The machine', columns: 1, children: [FieldInput({ source: 'name' }), FieldInput({ source: 'network', control: 'segmented' }), CreateCount({ name: 'count', label: 'How many', max: 20, numbered: ['name'] })] }),
    }),
  )

const checkMachine = (body: Record<string, unknown>) => ({
  errors: {
    ...(typeof body.name === 'string' && !/^[a-z0-9-]+$/.test(body.name) && { name: 'Use lowercase letters, digits and -' }),
    ...(body.network === 'static' && Number(body.count) > 1 && { network: 'A fixed address is for one machine: use DHCP to make several' }),
  },
})

const Lab = ({ onSaved, failing = false }: { onSaved?: (row: Record<string, unknown>) => void; failing?: boolean }) => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [] }, ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }) })
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'check_machine' && failing) throw new ApiError({ type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'The checks are down for maintenance' })
      if (name === 'check_machine') return checkMachine((options?.body ?? {}) as Record<string, unknown>)
      throw new Error(`No function ${name}`)
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/machines/new" workspace="Ana's lab" />
    </div>
  )
}

export const Checked: StoryObj = { name: 'A name and an address checked as they are typed', render: () => <Lab /> }

let saved: Record<string, unknown>[] = []

export const CheckedChecks: StoryObj = {
  name: 'A name and an address checked as they are typed (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => saved.push(row)} />,
  play: async ({ canvasElement }) => {
    saved = []
    const canvas = within(canvasElement)
    // Each problem shows under its field as soon as that field is answered
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'Web 1')
    expect(await canvas.findByText('Use lowercase letters, digits and -')).toBeVisible()
    await userEvent.clear(canvas.getByRole('textbox', { name: /Name/ }))
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'web')
    await waitFor(() => expect(canvas.queryByText('Use lowercase letters, digits and -')).toBeNull())
    // How many out of range says so, and a fixed address for several is refused
    const count = canvas.getByRole('spinbutton', { name: /How many/ })
    await userEvent.clear(count)
    await userEvent.type(count, '25')
    expect(await canvas.findByText('From 1 to 20')).toBeVisible()
    await userEvent.clear(count)
    await userEvent.type(count, '3')
    await userEvent.click(canvas.getByRole('button', { name: 'Fixed address' }))
    expect(await canvas.findByText('A fixed address is for one machine: use DHCP to make several')).toBeVisible()
    // Create sends nothing while a check finds something wrong
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    expect(saved).toEqual([])
    await userEvent.click(canvas.getByRole('button', { name: 'DHCP' }))
    await waitFor(() => expect(canvas.queryByText(/A fixed address is for one machine/)).toBeNull())
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    await waitFor(() => expect(saved.map((row) => row.name)).toEqual(['web-1', 'web-2', 'web-3']))
  },
}

export const OnAPhone: StoryObj = { ...CheckedChecks, name: 'On a phone', tags: ['play', 'phone'] }

/** A check that fails says why as a failed create does, and Create sends nothing. */
export const CheckFailsChecks: StoryObj = {
  name: 'A check that fails says why (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab failing onSaved={(row) => saved.push(row)} />,
  play: async ({ canvasElement }) => {
    saved = []
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'web')
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    // The failure's toast says why once it has come in
    const body = within(canvasElement.ownerDocument.body)
    await waitFor(() => expect(body.getByText('The checks are down for maintenance')).toBeVisible())
    expect(saved).toEqual([])
  },
}

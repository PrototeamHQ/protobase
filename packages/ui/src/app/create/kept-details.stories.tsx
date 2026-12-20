import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CreatePage, Details, FieldInput, Section, Summary } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Advanced options kept open', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// The hardware few change sits behind Advanced options, which stays open in the address with the answers
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), firmware: f.enum(['uefi', 'bios']).default('uefi') })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines').fields((r) => ({ firmware: r.firmware.valueLabels({ uefi: 'UEFI', bios: 'BIOS' }) })).createPage(
  CreatePage({
    keepAnswers: true,
    children: [
      Section({ title: 'The machine', columns: 1, children: FieldInput({ source: 'name' }) }),
      Details({ name: 'advanced', children: [Summary({ openText: 'Hide advanced options', children: 'Advanced options' }), Section({ title: 'Advanced', columns: 1, children: FieldInput({ source: 'firmware', control: 'segmented' }) })] }),
    ],
  }),
)

const Lab = ({ start }: { start: string }) => {
  const [api] = useState(() => fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [] } }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={start} workspace="Ana's lab" />
    </div>
  )
}

export const Closed: StoryObj = { name: 'Opened, and kept in the address', render: () => <Lab start="/machines/new" /> }

export const ClosedChecks: StoryObj = {
  ...Closed,
  name: 'Opened, and kept in the address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByText('Advanced options'))
    expect(await canvas.findByText('Hide advanced options')).toBeVisible()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'BIOS' })).toBeVisible())
  },
}

export const FromTheAddress: StoryObj = { name: 'Open from the address', render: () => <Lab start="/machines/new?advanced=true&name=web" /> }

export const FromTheAddressChecks: StoryObj = {
  ...FromTheAddress,
  name: 'Open from the address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Hide advanced options')).toBeVisible()
    await waitFor(() => expect(canvas.getByRole('button', { name: 'BIOS' })).toBeVisible())
    expect(canvas.getByDisplayValue('web')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...ClosedChecks, name: 'On a phone', tags: ['play', 'phone'] }

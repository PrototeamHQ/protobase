import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CreatePage, FieldInput, Section } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Side by side', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine's firmware and whether it starts once made, each a row of buttons rather than a select or a switch
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), firmware: f.enum(['uefi', 'bios']).default('uefi'), start: f.boolean().default(true) })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines')
  .fields((r) => ({ firmware: r.firmware.valueLabels({ uefi: 'UEFI', bios: 'BIOS' }), start: r.start.label('Start it') }))
  .createPage(CreatePage({ children: Section({ title: 'The machine', columns: 1, children: [FieldInput({ source: 'name' }), FieldInput({ source: 'firmware', control: 'segmented' }), FieldInput({ source: 'start', control: 'segmented' })] }) }))

const Lab = ({ onSaved }: { onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [] }, ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }) }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/machines/new" workspace="Ana's lab" />
    </div>
  )
}

export const SideBySide: StoryObj = { name: 'An enum and a boolean side by side', render: () => <Lab /> }

let saved: Record<string, unknown> | undefined

export const SideBySideChecks: StoryObj = {
  name: 'An enum and a boolean side by side (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => (saved = row)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('button', { name: 'UEFI' })).toHaveAttribute('aria-pressed', 'true')
    expect(canvas.getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'web1')
    await userEvent.click(canvas.getByRole('button', { name: 'BIOS' }))
    await userEvent.click(canvas.getByRole('button', { name: 'No' }))
    expect(canvas.getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    await waitFor(() => expect(saved).toMatchObject({ name: 'web1', firmware: 'bios', start: false }))
  },
}

export const OnAPhone: StoryObj = { ...SideBySideChecks, name: 'On a phone', tags: ['play', 'phone'] }

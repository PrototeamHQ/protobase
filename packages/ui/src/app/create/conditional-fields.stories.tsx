import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CreatePage, FieldInput, Section, Show } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Required and help by the answers', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine whose installer is required only for a desktop, and whose disk is asked with help that fits the OS type
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), os_type: f.enum(['linux', 'desktop']).default('linux'), iso: f.text().optional(), disk_gib: f.integer().optional() })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines')
  .fields((r) => ({ os_type: r.os_type.label('OS type').valueLabels({ linux: 'Linux', desktop: 'Desktop' }), iso: r.iso.label('ISO'), disk_gib: r.disk_gib.label('Disk (GiB)') }))
  .createPage(
    CreatePage({
      children: Section({
        title: 'The machine',
        columns: 1,
        children: [
          FieldInput({ source: 'name', required: true }),
          FieldInput({ source: 'os_type', control: 'segmented' }),
          FieldInput({ source: 'iso', required: "@form.os_type = 'desktop'", help: 'The installer it boots from.' }),
          Show({ when: "@form.os_type = 'desktop'", fallback: FieldInput({ source: 'disk_gib', help: 'A new disk, which takes room only as the guest writes.' }), children: FieldInput({ source: 'disk_gib', help: 'The desktop installer needs at least 64 GiB.' }) }),
        ],
      }),
    }),
  )

const Lab = ({ onSaved }: { onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [] }, ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }) }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/machines/new" workspace="Ana's lab" />
    </div>
  )
}

export const ByTheAnswers: StoryObj = { name: 'An installer required for a desktop', render: () => <Lab /> }

let saved: Record<string, unknown> | undefined

export const ByTheAnswersChecks: StoryObj = {
  name: 'An installer required for a desktop (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => (saved = row)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('A new disk, which takes room only as the guest writes.')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    // Nothing is sent while a required field is empty: it says so under the field
    expect(await canvas.findByText(/Name is required/)).toBeVisible()
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'desk1')
    await userEvent.click(canvas.getByRole('button', { name: 'Desktop' }))
    // The disk keeps what was asked, with the help for a desktop, and the installer is required now
    expect(await canvas.findByText('The desktop installer needs at least 64 GiB.')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    expect(await canvas.findByText(/ISO is required/)).toBeVisible()
    await userEvent.type(canvas.getByRole('textbox', { name: /ISO/ }), 'desktop.iso')
    await userEvent.type(canvas.getByRole('textbox', { name: /Disk/ }), '80')
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    await waitFor(() => expect(saved).toMatchObject({ name: 'desk1', os_type: 'desktop', iso: 'desktop.iso', disk_gib: 80 }))
  },
}

export const OnAPhone: StoryObj = { ...ByTheAnswersChecks, name: 'On a phone', tags: ['play', 'phone'] }

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CreatePage, FieldInput, Section, Show } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Answers that rule others out', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine made from a template or as a copy, never both; Secure Boot only with UEFI; a user only with cloud-init,
// sent empty once cloud-init is turned off again
const machines = resource('machines')
  .table('machines')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    name: f.text(),
    template: f.text().optional(),
    copy_of: f.text().optional(),
    firmware: f.enum(['uefi', 'bios']).default('uefi'),
    secure_boot: f.boolean().default(true),
    cloud_init: f.boolean().default(false),
    cloud_user: f.text().optional(),
  })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines')
  .fields((r) => ({ copy_of: r.copy_of.label('Copy of'), firmware: r.firmware.valueLabels({ uefi: 'UEFI', bios: 'BIOS' }), secure_boot: r.secure_boot.label('Secure Boot'), cloud_init: r.cloud_init.label('cloud-init'), cloud_user: r.cloud_user.label('User') }))
  .createPage(
    CreatePage({
      clearHidden: true,
      children: Section({
        title: 'The machine',
        columns: 1,
        children: [
          FieldInput({ source: 'name' }),
          FieldInput({ source: 'template', clears: ['copy_of'] }),
          FieldInput({ source: 'copy_of', clears: ['template'] }),
          FieldInput({ source: 'firmware', control: 'segmented' }),
          FieldInput({ source: 'secure_boot', control: 'segmented', disabled: "@form.firmware != 'uefi'" }),
          FieldInput({ source: 'cloud_init', control: 'segmented' }),
          Show({ when: '@form.cloud_init', children: FieldInput({ source: 'cloud_user' }) }),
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

export const Rules: StoryObj = { name: 'A template or a copy, Secure Boot with UEFI', render: () => <Lab /> }

let saved: Record<string, unknown> | undefined

export const RulesChecks: StoryObj = {
  name: 'A template or a copy, Secure Boot with UEFI (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab onSaved={(row) => (saved = row)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'web1')
    await userEvent.type(canvas.getByRole('textbox', { name: /Template/ }), 'standard')
    // Picking a copy empties the template, as each rules the other out
    await userEvent.type(canvas.getByRole('textbox', { name: /Copy of/ }), 'db1')
    expect(canvas.getByRole('textbox', { name: /Template/ })).toHaveValue('')
    // BIOS rules Secure Boot out: it shows as no choice, and goes off
    expect(canvas.getAllByRole('button', { name: 'Yes' })).toHaveLength(2)
    await userEvent.click(canvas.getByRole('button', { name: 'BIOS' }))
    await waitFor(() => expect(canvas.getAllByRole('button', { name: 'Yes' })).toHaveLength(1))
    await userEvent.click(canvas.getByRole('button', { name: 'Yes' }))
    await userEvent.type(await canvas.findByRole('textbox', { name: /User/ }), 'ops')
    // Turning cloud-init off again hides the user, which is then sent empty
    await userEvent.click(canvas.getAllByRole('button', { name: 'No' }).at(-1)!)
    await waitFor(() => expect(canvas.queryByRole('textbox', { name: /User/ })).toBeNull())
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    await waitFor(() => expect(saved).toMatchObject({ name: 'web1', copy_of: 'db1', firmware: 'bios', secure_boot: false, cloud_init: false, cloud_user: null }))
    expect(saved?.template ?? null).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...RulesChecks, name: 'On a phone', tags: ['play', 'phone'] }

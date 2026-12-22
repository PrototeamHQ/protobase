import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { CreatePage, FieldInput, Section } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Made up once per visit', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine named after its template with a random end, and a password made up for it: both stay as the template or
// the OS type changes, until the person asks for a new password
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), template: f.text().optional(), os_type: f.enum(['linux', 'desktop']).default('linux'), name: f.text(), password: f.text().optional().sensitive() })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines')
  .fields((r) => ({ os_type: r.os_type.label('OS type').valueLabels({ linux: 'Linux', desktop: 'Desktop' }) }))
  .createPage(
    CreatePage({
      defaults: 'machine_defaults',
      defaultsQuery: { template: '{{@form.template}}', os_type: '{{@form.os_type}}' },
      defaultsSeed: 'seed',
      children: Section({
        title: 'The machine',
        columns: 1,
        children: [FieldInput({ source: 'template' }), FieldInput({ source: 'os_type', control: 'segmented' }), FieldInput({ source: 'name' }), FieldInput({ source: 'password', regenerate: 'New password', plain: true })],
      }),
    }),
  )

// The server's side: what it makes up comes from the seed, so the same seed answers the same; a new one only for what is regenerated
const machineDefaults = (query: Record<string, unknown>) => {
  const seed = String(query.seed ?? '')
  return { name: `${query.template || 'vm'}-${seed.slice(0, 4)}`, password: `pw-${seed.slice(4, 12)}` }
}

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [] } })
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'machine_defaults') return machineDefaults((options?.query ?? {}) as Record<string, unknown>)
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

export const MadeUp: StoryObj = { name: 'A name and a password made up once', render: () => <Lab /> }

const valueOf = (element: HTMLElement) => (element as HTMLInputElement).value

export const MadeUpChecks: StoryObj = {
  ...MadeUp,
  name: 'A name and a password made up once (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const password = await canvas.findByRole('textbox', { name: /Password/ })
    await waitFor(() => expect(valueOf(password)).toMatch(/^pw-/))
    const first = valueOf(password)
    // The name follows the template, keeping its random end; the password stays as it is
    await userEvent.type(canvas.getByRole('textbox', { name: /Template/ }), 'standard')
    const name = canvas.getByRole('textbox', { name: /Name/ })
    await waitFor(() => expect(valueOf(name)).toMatch(/^standard-/))
    await userEvent.click(canvas.getByRole('button', { name: 'Desktop' }))
    expect(valueOf(password)).toBe(first)
    // A new password only when asked, and the name keeps its end
    const end = valueOf(name)
    await userEvent.click(canvas.getByRole('button', { name: 'New password' }))
    await waitFor(() => expect(valueOf(password)).not.toBe(first))
    expect(valueOf(name)).toBe(end)
  },
}

export const OnAPhone: StoryObj = { ...MadeUpChecks, name: 'On a phone', tags: ['play', 'phone'] }

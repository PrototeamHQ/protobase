import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { CreatePage, FieldInput, FileInput, Section, Show, Step, Steps, Text } from '@protobase/layout'
import { appPath, f, l, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/As a tree', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine manager's New machine form, as a tree of blocks: the machine and its host, a desktop's own settings only for
// a desktop, and access with a password the server makes up; the hardware's defaults follow the OS type, from the server.
const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable() })
  .primaryKey((r) => r.id)
const machines = resource('machines')
  .table('machines')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    name: f.text(),
    notes: f.text(),
    host_id: f.relation('hosts'),
    os_type: f.enum(['linux', 'desktop']).default('linux'),
    vcpus: f.integer(),
    unattended: f.boolean(),
    user: f.text(),
    password: f.text(),
  })
  .primaryKey((r) => r.id)

const machineForm = CreatePage({
  defaults: 'machine_defaults',
  defaultsQuery: { os_type: '{{@form.os_type}}' },
  children: Steps({
    children: [
      Step({
        name: 'machine',
        label: 'The machine',
        children: [
          Section({ title: 'The machine', children: [FieldInput({ source: 'name' }), FieldInput({ source: 'host_id', label: 'Host' }), FieldInput({ source: 'os_type', label: 'OS type' }), FieldInput({ source: 'vcpus', label: 'vCPUs', help: 'Two for Linux, four for a desktop, unless you choose' })] }),
          Show({
            when: "@form.os_type = 'desktop'",
            children: Section({ title: 'Desktop', children: FieldInput({ source: 'unattended', label: 'Hands-off install' }) }),
          }),
        ],
      }),
      Step({
        name: 'access',
        label: 'Access',
        children: Section({
          title: 'Access',
          columns: 1,
          children: [
            FieldInput({ source: 'user' }),
            FieldInput({ source: 'password', help: 'Made at random for you; type your own to change it' }),
            FileInput({ name: 'keys', function: 'read_keys', label: 'Or take the user from a key file', accept: '.pub', children: Text({ children: 'Read {{count}} key for {{user}}' }) }),
          ],
        }),
      }),
    ],
  }),
})

// The server's side: the OS type's hardware and a password made up for each form, and the user a key file names
const functions = async (name: string, options?: InvokeOptions) => {
  if (name === 'machine_defaults') return { vcpus: options?.query?.os_type === 'desktop' ? 4 : 2, password: 'k3f9-tq8w-zx2p' }
  if (name === 'read_keys') {
    const user = (await (options?.raw as Blob).text()).trim().split(' ').at(-1)?.split('@')[0]
    return { count: 1, user, values: { user } }
  }
  throw new Error(`No function ${name}`)
}

// On the machine's own page, its access is a block of the same fields, drawn and saved with the page
const machinesView = view<typeof machines>('machines')
  .names({ singular: 'Machine', plural: 'Machines' })
  .layout((r) => [l.section('The machine', [r.name, r.host_id, r.os_type, r.vcpus]), l.blocks(Section({ title: 'Access', columns: 1, children: [FieldInput({ source: 'user' }), FieldInput({ source: 'password', label: 'Console password' })] }))])

const Lab = ({ start, onSaved, tree = machineForm }: { start: string; tree?: typeof machineForm; onSaved?: (row: Record<string, unknown>) => void }) => {
  const [api] = useState(() => {
    const base = fakeApi({
      resources: [hosts.toModel(), machines.toModel()],
      views: [view<typeof hosts>('hosts').toModel(), machinesView.fields((r) => ({ notes: r.notes.multiline() })).createPage(tree).toModel()],
      rows: { hosts: [{ id: 1, name: 'rack-1' }], machines: [{ id: 7, name: 'db1', host_id: 1, os_type: 'linux', vcpus: 2, unattended: false, user: 'ops', password: 'old-pass' }] },
      ...(onSaved && { afterWrite: (_resource: string, row: Record<string, unknown>) => onSaved(row) }),
    })
    return { ...base, client: { ...base.client, invoke: functions } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={start} workspace="Ana's lab" />
    </div>
  )
}

export const FieldsInStep: StoryObj = {
  tags: ['play'],
  render: () => {
    const tree = CreatePage({
      children: Steps({
        children: [
          Step({ name: 'machine', label: 'The machine', children: [FieldInput({ source: 'notes' }), FieldInput({ source: 'name' }), FieldInput({ source: 'user' })] }),
          Step({ name: 'access', label: 'Access', children: FieldInput({ source: 'password' }) }),
        ],
      }),
    })
    return <Lab tree={tree} start={appPath({ kind: 'create', resource: 'machines' })} />
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const name = await canvas.findByRole('textbox', { name: /Name/ })
    const user = canvas.getByRole('textbox', { name: /User/ })
    const fields = name.closest('.form-fields')!
    expect(fields).toContainElement(canvas.getByRole('textbox', { name: /Notes/ }))
    expect(fields).toContainElement(user)
    const [notesBox, nameBox, userBox] = Array.from(fields.children, (field) => field.getBoundingClientRect())
    expect(nameBox!.top - notesBox!.bottom).toBeCloseTo(20, 0)
    expect(userBox!.top - nameBox!.bottom).toBeCloseTo(20, 0)
  },
}

export const AsATree: StoryObj = { name: 'Steps, conditions and defaults', render: () => <Lab start={appPath({ kind: 'create', resource: 'machines' })} /> }

export const AsATreeChecks: StoryObj = {
  ...AsATree,
  name: 'Steps, conditions and defaults (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'New machine' })).toBeVisible()
    // The server's default for Linux, and no desktop settings
    expect(await canvas.findByDisplayValue('2')).toBeVisible()
    expect(canvas.queryByText('Hands-off install')).toBeNull()
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'web1')
    // The next step is a link of its own, and what was typed stays
    const access = canvas.getByRole('link', { name: /Access/ })
    expect(access).toHaveAttribute('href', '/machines/new/access')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    expect(await canvas.findByDisplayValue('k3f9-tq8w-zx2p')).toBeVisible()
    expect(canvas.queryByRole('textbox', { name: /Name/ })).toBeNull()
    // A key file the server reads fills the user
    await userEvent.upload(canvas.getByLabelText('Or take the user from a key file'), new File(['ssh-ed25519 AAAA ops@laptop'], 'id.pub', { type: 'text/plain' }))
    expect(await canvas.findByText('Read 1 key for ops')).toBeVisible()
    expect(canvas.getByDisplayValue('ops')).toBeVisible()
    await userEvent.click(canvas.getByRole('link', { name: 'Back' }))
    expect(await canvas.findByDisplayValue('web1')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Create machine' }))
    await waitFor(() => expect(canvas.queryByRole('heading', { name: 'New machine' })).toBeNull())
    expect(await canvas.findByDisplayValue('k3f9-tq8w-zx2p')).toBeVisible()
  },
}

export const ForDesktop: StoryObj = {
  name: 'A desktop, from the address',
  render: () => <Lab start={appPath({ kind: 'create', resource: 'machines', values: { os_type: 'desktop', name: 'build-agent' } })} />,
}

export const ForDesktopChecks: StoryObj = {
  ...ForDesktop,
  name: 'A desktop, from the address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The address's OS type shows a desktop's settings, and the server's defaults follow it
    expect(await canvas.findByText('Hands-off install')).toBeVisible()
    expect(await canvas.findByDisplayValue('4')).toBeVisible()
    expect(canvas.getByDisplayValue('build-agent')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...AsATree, name: 'On a phone', globals: { viewport: { value: 'phone360' } } }

export const InRecordBlocks: StoryObj = { name: "A record page's blocks", render: () => <Lab start={appPath({ kind: 'record', resource: 'machines', key: 7 })} /> }

const saved: Array<Record<string, unknown>> = []

export const InRecordBlocksChecks: StoryObj = {
  name: "A record page's blocks (checks)",
  tags: ['play', '!dev'],
  render: () => <Lab start={appPath({ kind: 'record', resource: 'machines', key: 7 })} onSaved={(row) => saved.push(row)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The block's fields are the record's form, with their own label, saved with the page's Save
    const password = await canvas.findByRole('textbox', { name: /Console password/ })
    expect(password).toHaveValue('old-pass')
    await userEvent.clear(password)
    await userEvent.type(password, 'new-pass')
    await userEvent.click(canvas.getAllByRole('button', { name: 'Save' })[0]!)
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ id: 7, password: 'new-pass', user: 'ops' }))
  },
}

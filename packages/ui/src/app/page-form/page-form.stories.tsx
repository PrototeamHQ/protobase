import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { Answered, Checklist, CodeBlock, CopyButton, CreatePage, FieldInput, Form, Input, page, Page, Select, Text } from '@protobase/layout'
import { appPath, f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)
const operations = resource('operations')
  .table('operations')
  .fields({ id: f.integer().readOnly().filterable().sortable(), kind: f.text(), host_id: f.relation('hosts'), name: f.text() })
  .primaryKey((r) => r.id)
const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), region: f.text() })
  .primaryKey((r) => r.id)

// Inviting someone to an app: a name, an email, a role from the server and a secret key; the server answers a command
const invite = page(
  'invite',
  Page({
    title: 'Invite someone',
    children: Form({
      submit: 'Invite',
      call: 'invite_user',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        Input({ name: 'email', label: 'Email', type: 'email', required: true }),
        Select({ name: 'role', label: 'Role', choices: { function: 'roles' }, required: true }),
        Input({ name: 'key', label: 'Their key', type: 'secret' }),
        Answered({ title: 'Invited', children: [Text({ children: 'Send them: {{@data.answer.command}}' }), CodeBlock({ source: 'command' }), CopyButton({ value: '{{@data.answer.command}}', label: 'Copy the command' })] }),
      ],
    }),
  }),
)

// A storage pool on several hosts at once: one operation for each host picked, in one transaction
const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: 'Add',
      create: 'operations',
      each: 'host_ids',
      body: { kind: 'storage.pool_add', host_id: '{{@form.host_ids}}', name: '{{@form.name}}' },
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        Checklist({ name: 'host_ids', label: 'Hosts', required: true, choices: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }] }),
        Answered({ title: 'Asked the hosts' }),
      ],
    }),
  }),
)

// A new app is set up by a function, whose answer names the app it made, which the page then opens
const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .createPage(CreatePage({ call: 'set_up_app', go: { kind: 'record', resource: 'apps', key: '{{@data.answer.id}}' }, children: [FieldInput({ source: 'name' }), FieldInput({ source: 'region' })] }))

const calls: Array<{ name: string; body: unknown }> = []

const functions = async (name: string, options?: InvokeOptions) => {
  calls.push({ name, body: options?.body })
  if (name === 'roles') return [{ id: 'editor', name: 'Editor' }, { id: 'viewer', name: 'Viewer' }]
  const body = options?.body as Record<string, unknown>
  if (name === 'invite_user') {
    if (String(body.email).endsWith('@blocked.example')) throw new ApiError({ type: 'urn:protobase:problem:invalid-input', title: 'Unprocessable Entity', status: 422, detail: 'Not invited', errors: [{ field: 'email', message: 'That domain takes no invitations' }] })
    return { command: `join --token abc --as ${body.role}` }
  }
  if (name === 'set_up_app') return { id: 1 }
  throw new Error(`No function ${name}`)
}

const Lab = ({ start }: { start: string }) => {
  const [client] = useState(() => {
    const base = fakeApi({
      resources: [hosts.toModel(), operations.toModel(), apps.toModel()],
      views: [view<typeof hosts>('hosts').title((r) => r.name).toModel(), view<typeof operations>('operations').title((r) => r.kind).toModel(), appsView.toModel()],
      pages: [invite.toModel(), addPool.toModel()],
      rows: { hosts: [{ id: 1, name: 'rack-1' }, { id: 2, name: 'rack-2' }], operations: [], apps: [{ id: 1, name: 'shop', region: 'eu' }] },
      permissions: { apps: { read: true, create: false, update: false, delete: false, conditional: [] }, operations: { read: true, create: true, update: false, delete: false, conditional: [] }, hosts: { read: true, create: false, update: false, delete: false, conditional: [] } },
    })
    return { ...base.client, invoke: functions } as typeof base.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={start} />
    </div>
  )
}

/** A page's form calls a function with its inputs, shows a refusal under the input it names, then shows the answer in place of the form. */
export const CallsAndShowsTheAnswer: StoryObj = {
  tags: ['play'],
  render: () => <Lab start="/invite" />,
  play: async ({ canvasElement }) => {
    calls.length = 0
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'Bo')
    await userEvent.type(canvas.getByRole('textbox', { name: /Email/ }), 'bo@blocked.example')
    await userEvent.selectOptions(await canvas.findByRole('combobox', { name: /Role/ }), 'editor')
    await userEvent.type(canvas.getByLabelText(/Their key/), 'k-123')
    await userEvent.click(canvas.getByRole('button', { name: 'Invite' }))
    expect(await canvas.findByText('That domain takes no invitations')).toBeVisible()
    const email = canvas.getByRole('textbox', { name: /Email/ })
    await userEvent.clear(email)
    await userEvent.type(email, 'bo@lab.example')
    await userEvent.click(canvas.getByRole('button', { name: 'Invite' }))
    expect(await canvas.findByText('Send them: join --token abc --as editor')).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Copy the command' })).toBeVisible()
    expect(canvas.getByText('join --token abc --as editor', { selector: 'pre, code, pre *' })).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Invite' })).toBeNull()
    // Every input went to the function by name, the secret one too
    await expect(calls.filter((call) => call.name === 'invite_user').at(-1)?.body).toEqual({ name: 'Bo', email: 'bo@lab.example', role: 'editor', key: 'k-123' })
  },
}

/** A form that creates one record for each host picked, in one write, then links to each. */
export const CreatesOneForEach: StoryObj = {
  tags: ['play'],
  render: () => <Lab start="/add-pool" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'tank')
    await userEvent.click(canvas.getByRole('checkbox', { name: 'rack-1' }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'rack-2' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Add' }))
    expect(await canvas.findByRole('heading', { name: 'Asked the hosts' })).toBeVisible()
    const links = canvas.getAllByRole('link', { name: /^Open storage\.pool_add/ })
    await expect(links).toHaveLength(2)
    for (const link of links) await expect(link.getAttribute('href')).toMatch(/^\/operations\/\d+$/)
  },
}

/** A create page that posts to a function instead of creating, then opens the record its answer names; New shows though the resource's access refuses creates. */
export const CreatePageCallsThenGoes: StoryObj = {
  tags: ['play'],
  render: () => <Lab start={appPath({ kind: 'create', resource: 'apps' })} />,
  play: async ({ canvasElement }) => {
    calls.length = 0
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'shop')
    await userEvent.type(canvas.getByRole('textbox', { name: /Region/ }), 'eu')
    await userEvent.click(canvas.getByRole('button', { name: 'Create app' }))
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Create app' })).toBeNull())
    await expect(calls.at(-1)).toEqual({ name: 'set_up_app', body: { name: 'shop', region: 'eu' } })
    expect(await canvas.findByRole('heading', { name: 'shop' })).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...CallsAndShowsTheAnswer, tags: ['play', 'phone'] }

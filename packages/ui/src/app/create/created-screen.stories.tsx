import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { CodeBlock, CreateCount, CreatePage, Created, DateField, FieldInput, Open, Section, Show, Text } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/What shows once made', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Machines whose password shows once, only when one was given; else the machine opens. Hosts are added by a command the
// server makes, which shows with when it expires.
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), password: f.text().optional().sensitive() })
  .primaryKey((r) => r.id)
const hosts = resource('hosts')
  .table('hosts')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const machinesView = view<typeof machines>('machines').createPage(
  CreatePage({
    children: [
      Section({ title: 'The VM', columns: 1, children: [FieldInput({ source: 'name' }), FieldInput({ source: 'password' }), CreateCount({ name: 'count', label: 'How many', max: 5, numbered: ['name'] })] }),
      Created({
        when: '@form.password:*',
        title: { one: '{{@form.name}} is being created', other: '# VMs are being created' },
        open: { one: 'Open the VM', other: 'Open the VMs' },
        children: Text({ children: 'Sign in with {{@form.password}}. This is the only time it shows.' }),
      }),
    ],
  }),
)

const hostsView = view<typeof hosts>('hosts').createPage(
  CreatePage({
    call: 'host_join_tokens',
    submit: 'Show install command',
    children: [
      Section({ title: 'The host', columns: 1, children: FieldInput({ source: 'name' }) }),
      Created({
        title: 'Install command',
        children: [
          CodeBlock({ source: 'command' }),
          Show({ when: 'expires_at:*', children: Text({ children: ['Runs once, until ', DateField({ source: 'expires_at', showTime: true })] }) }),
          // Its parts share the page's state: the Open and the Show beside it meet
          Show({ when: 'NOT @open.how', children: Open({ name: 'how', label: 'How it joins' }) }),
          Show({ when: '@open.how', children: Text({ children: 'The command joins the host to the manager once, then the token expires.' }) }),
        ],
      }),
    ],
  }),
)

const Lab = ({ start }: { start: string }) => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [machines.toModel(), hosts.toModel()], views: [machinesView.toModel(), hostsView.toModel()], rows: { machines: [], hosts: [] } })
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'host_join_tokens') return { command: `curl -fsSL https://manager.example/join | sh -s ${String((options?.body as Record<string, unknown>)?.name)} t0k3n`, expires_at: '2026-12-20T15:30:00Z' }
      throw new Error(`No function ${name}`)
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={start} workspace="Ana's lab" />
    </div>
  )
}

export const PasswordOnce: StoryObj = { name: 'A password shows once, for several', render: () => <Lab start="/machines/new" /> }

export const PasswordOnceChecks: StoryObj = {
  ...PasswordOnce,
  name: 'A password shows once, for several (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'web')
    await userEvent.type(canvas.getByLabelText('Password', { selector: 'input' }), 'k3f9-tq8w')
    const count = canvas.getByRole('spinbutton', { name: /How many/ })
    await userEvent.clear(count)
    await userEvent.type(count, '2')
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    expect(await canvas.findByRole('heading', { name: '2 VMs are being created' })).toBeVisible()
    expect(canvas.getByText('Sign in with k3f9-tq8w. This is the only time it shows.')).toBeVisible()
    // One button opens the list of what it made
    expect(canvas.getByRole('link', { name: 'Open the VMs' })).toHaveAttribute('href', '/machines')
  },
}

export const NothingToShow: StoryObj = { name: 'Without a password the VM opens', render: () => <Lab start="/machines/new" /> }

export const NothingToShowChecks: StoryObj = {
  ...NothingToShow,
  name: 'Without a password the VM opens (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'db1')
    await userEvent.click(canvas.getByRole('button', { name: /^Create/ }))
    await waitFor(() => expect(canvas.queryByRole('heading', { name: /being created/ })).toBeNull())
    expect(await canvas.findByRole('heading', { name: 'db1' })).toBeVisible()
  },
}

export const AnswerAsFields: StoryObj = { name: 'A command and when it expires, from the answer', render: () => <Lab start="/hosts/new" /> }

export const AnswerAsFieldsChecks: StoryObj = {
  ...AnswerAsFields,
  name: 'A command and when it expires, from the answer (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'rack-3')
    await userEvent.click(canvas.getByRole('button', { name: 'Show install command' }))
    expect(await canvas.findByRole('heading', { name: 'Install command' })).toBeVisible()
    expect(canvas.getByText(/sh -s rack-3 t0k3n/)).toBeVisible()
    expect(canvas.getByText(/Runs once, until/)).toBeVisible()
    expect(canvasElement.querySelector('time')).not.toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'How it joins' }))
    expect(await canvas.findByText(/joins the host to the manager once/)).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...PasswordOnceChecks, name: 'On a phone', tags: ['play', 'phone'] }

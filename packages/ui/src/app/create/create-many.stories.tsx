import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CopyButton, CreateCount, Created, CreatePage, FieldInput, Section, Text } from '@protobase/layout'
import { appPath, f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Several at once', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Machines with a sign-in password that the server keeps only a hash of, so the person sees it once, as they create them
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), password: f.text().sensitive() })
  .primaryKey((r) => r.id)

const machineForm = CreatePage({
  children: [
    Section({ title: 'The machines', children: [FieldInput({ source: 'name' }), FieldInput({ source: 'password' }), CreateCount({ name: 'count', label: 'How many', max: 5, numbered: ['name'], help: 'Each name ends in its number' })] }),
    Created({ children: [Text({ children: 'Sign in as ops with {{@form.password}}. This is the only time it shows.' }), CopyButton({ value: '{{@form.password}}', label: 'Copy the password' })] }),
  ],
})

const machinesView = view<typeof machines>('machines').names({ singular: 'Machine', plural: 'Machines' }).createPage(machineForm)

const Lab = ({ made }: { made: Array<Record<string, unknown>> }) => {
  const [api] = useState(() => fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], rows: { machines: [] }, afterWrite: (_resource, row) => made.push(row) }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={appPath({ kind: 'create', resource: 'machines' })} />
    </div>
  )
}

const made: Array<Record<string, unknown>> = []

/** Three machines from one form, numbered, then the password they were made with, once, and a link to each. */
export const MakesSeveralThenShowsOnce: StoryObj = {
  tags: ['play'],
  render: () => <Lab made={made} />,
  play: async ({ canvasElement }) => {
    made.length = 0
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'web')
    await userEvent.type(canvas.getAllByLabelText(/Password/)[0]!, 's3cret-pass')
    const count = canvas.getByRole('spinbutton', { name: /How many/ })
    await expect(count).toHaveValue(1)
    await userEvent.clear(count)
    await userEvent.type(count, '3')
    await userEvent.click(canvas.getByRole('button', { name: 'Create machine' }))
    expect(await canvas.findByRole('heading', { name: '3 machines created' })).toBeVisible()
    await expect(made.map((row) => row.name)).toEqual(['web-1', 'web-2', 'web-3'])
    expect(canvas.getByText('Sign in as ops with s3cret-pass. This is the only time it shows.')).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Copy the password' })).toBeVisible()
    const links = canvas.getAllByRole('link', { name: /^Open web-/ })
    await expect(links.map((link) => link.getAttribute('href'))).toEqual(made.map((row) => `/machines/${row.id}`))
  },
}

/** One machine is one create, and the page still shows its password once instead of opening it. */
export const OneThenShowsOnce: StoryObj = {
  tags: ['play'],
  render: () => <Lab made={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Name/ }), 'db')
    await userEvent.type(canvas.getAllByLabelText(/Password/)[0]!, 'other-pass')
    await userEvent.click(canvas.getByRole('button', { name: 'Create machine' }))
    expect(await canvas.findByRole('heading', { name: 'Machine created' })).toBeVisible()
    expect(canvas.getByRole('link', { name: 'Open db' })).toHaveAttribute('href', '/machines/1')
  },
}

export const OnAPhone: StoryObj = { ...MakesSeveralThenShowsOnce, tags: ['play', 'phone'] }

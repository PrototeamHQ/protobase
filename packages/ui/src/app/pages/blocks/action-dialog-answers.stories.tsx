import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions } from '@protobase/client'
import { Action, Page, RecordCard, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Action dialog that waits for its answers', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A sign-off whose boxes say what each covers: no label over them, and Approve held until each is ticked
const waits = resource('waits')
  .table('waits')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text(), checklist: f.json().optional(), checked: f.json().optional(), state: f.enum(['waiting', 'approved']).filterable() })
  .primaryKey((r) => r.id)

const views = [
  view<typeof waits>('waits')
    .title((r) => r.title)
    .actions((a) => [a.update('approve', { label: 'Approve', when: "state = 'waiting'", inputs: (i) => [i.checklist('checked', { label: 'Checked', from: 'checklist' })], set: { checked: '{{checked}}', state: 'approved' } })]),
]

const approve = Action({ name: 'approve', title: '{{title}}', intro: 'Tick each detail you confirm.', submitDisabled: 'NOT @form.valid', inputs: { checked: { label: false } } })

const pages = [page('todo', Page({ title: 'To do', children: RecordCard({ resource: 'waits', recordKey: '1', children: approve }) }))]

const permissions: Record<string, ResourcePermissions> = { waits: { read: true, create: false, update: true, delete: false, conditional: [] } }

const ToDo = () => {
  const [api] = useState(() => fakeApi({ resources: [waits.toModel()], views: views.map((entry) => entry.toModel()), pages: pages.map((entry) => entry.toModel()), rows: { waits: [{ id: 1, title: 'Billing on the shop', checklist: ['The deploy is green', 'Prices match the plan'], checked: null, state: 'waiting' }] }, permissions }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/todo" />
    </div>
  )
}

export const Waits: StoryObj = { name: 'Approve once each box is ticked', render: () => <ToDo /> }

export const WaitsChecks: StoryObj = {
  ...Waits,
  name: 'Approve once each box is ticked (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.click(await canvas.findByRole('button', { name: 'Approve' }))
    const dialog = within(await body.findByRole('dialog', { name: 'Billing on the shop' }))
    // No label over the boxes, and no lone required mark
    expect(dialog.queryByText('Checked')).toBeNull()
    expect(dialog.queryByText('*')).toBeNull()
    const button = dialog.getByRole('button', { name: 'Approve' })
    expect(button).toBeDisabled()
    await userEvent.click(dialog.getByRole('checkbox', { name: 'The deploy is green' }))
    expect(button).toBeDisabled()
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Prices match the plan' }))
    await waitFor(() => expect(button).toBeEnabled())
  },
}

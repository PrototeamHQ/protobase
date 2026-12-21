import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions } from '@protobase/client'
import { Action, Page, RecordCard, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Action held that looks enabled', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A wait whose checklist is not written yet: Approve looks as usual, and its dialog says why over Cancel and Approve held
const waits = resource('waits')
  .table('waits')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text(), listed: f.boolean(), state: f.enum(['waiting', 'approved']).filterable() })
  .primaryKey((r) => r.id)

const views = [view<typeof waits>('waits').title((r) => r.title).actions((a) => [a.update('approve', { label: 'Approve', when: "state = 'waiting'", set: { state: 'approved' } })])]

const approve = Action({ name: 'approve', title: '{{title}}', disable: [{ when: 'NOT listed', reason: 'Its checklist is not written yet; the answerer writes it on its next pass.', looksEnabled: true }] })

const pages = [page('todo', Page({ title: 'To do', children: RecordCard({ resource: 'waits', recordKey: '1', children: approve }) }))]

const permissions: Record<string, ResourcePermissions> = { waits: { read: true, create: false, update: true, delete: false, conditional: [] } }

const ToDo = () => {
  const [api] = useState(() => fakeApi({ resources: [waits.toModel()], views: views.map((entry) => entry.toModel()), pages: pages.map((entry) => entry.toModel()), rows: { waits: [{ id: 1, title: 'Move the aliases', listed: false, state: 'waiting' }] }, permissions }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/todo" />
    </div>
  )
}

export const Held: StoryObj = { name: 'Held, looking enabled', render: () => <ToDo /> }

export const HeldChecks: StoryObj = {
  ...Held,
  name: 'Held, looking enabled (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    const approve = await canvas.findByRole('button', { name: 'Approve' })
    expect(approve).not.toHaveAttribute('aria-disabled')
    await userEvent.click(approve)
    const dialog = within(await body.findByRole('dialog', { name: 'Move the aliases' }))
    expect(dialog.getByText('Its checklist is not written yet; the answerer writes it on its next pass.')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(dialog.queryByRole('button', { name: 'Close' })).toBeNull()
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  },
}

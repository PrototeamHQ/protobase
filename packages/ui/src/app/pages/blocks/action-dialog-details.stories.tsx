import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions } from '@protobase/client'
import { Action, Page, RecordCard, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Action dialog details', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Two lines of a to-do: one too vague to sign, which looks ready and offers to ask again; one to mark done, whose dialog
// says Done and opens on Cancel
const waits = resource('waits')
  .table('waits')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text(), unclear: f.text().optional(), checklist: f.json().optional(), checked: f.json().optional(), state: f.enum(['waiting', 'done']).filterable() })
  .primaryKey((r) => r.id)

const views = [
  view<typeof waits>('waits')
    .title((r) => r.title)
    .actions((a) => [
      a.update('done', { label: 'Done', when: "state = 'waiting'", inputs: (i) => [i.checklist('checked', { label: 'Checked', from: 'checklist' })], set: { checked: '{{checked}}', state: 'done' } }),
      a.link('clearer', { label: 'Ask for a clearer request', to: { kind: 'record', resource: 'waits', key: '{{id}}' } }),
    ]),
]

const done = Action({
  name: 'done',
  label: 'Mark done',
  submit: 'Done',
  title: '{{title}}',
  initialFocus: 'cancel',
  disable: [{ when: 'NOT isNull(unclear)', reason: 'This ask is too vague to sign: {{unclear}}', offer: 'clearer', looksEnabled: true }],
})

const pages = [page('todo', Page({ title: 'To do', children: [RecordCard({ title: 'Vague', resource: 'waits', recordKey: '1', children: done }), RecordCard({ title: 'Clear', resource: 'waits', recordKey: '2', children: done })] }))]

const permissions: Record<string, ResourcePermissions> = { waits: { read: true, create: false, update: true, delete: false, conditional: [] } }

const rows = {
  waits: [
    { id: 1, title: 'Rotate the key', unclear: 'It does not say which key.', checklist: [], checked: null, state: 'waiting' },
    { id: 2, title: 'Move the mail', unclear: null, checklist: ['The records point at the new host', 'Mail arrives'], checked: null, state: 'waiting' },
  ],
}

const ToDo = () => {
  const [api] = useState(() => fakeApi({ resources: [waits.toModel()], views: views.map((entry) => entry.toModel()), pages: pages.map((entry) => entry.toModel()), rows, permissions }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/todo" />
    </div>
  )
}

export const Details: StoryObj = { name: 'A vague line and a line to mark done', render: () => <ToDo /> }

export const DetailsChecks: StoryObj = {
  ...Details,
  name: 'A vague line and a line to mark done (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    const [vague, clear] = await canvas.findAllByRole('button', { name: 'Mark done' })
    // Too vague: looks ready, and its dialog says why in muted words beside Close and the way on
    expect(vague).not.toHaveAttribute('aria-disabled')
    await userEvent.click(vague!)
    const held = within(await body.findByRole('dialog', { name: 'Rotate the key' }))
    expect(held.getByText('This ask is too vague to sign: It does not say which key.').parentElement).toHaveClass('text-muted-foreground')
    expect(held.getByRole('link', { name: 'Ask for a clearer request' })).toBeVisible()
    expect(held.getByRole('button', { name: 'Close' })).toHaveFocus()
    await userEvent.click(held.getByRole('button', { name: 'Close' }))
    // Its own button says Done, and Cancel holds focus as it opens
    await userEvent.click(clear!)
    const dialog = within(await body.findByRole('dialog', { name: 'Move the mail' }))
    expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  },
}

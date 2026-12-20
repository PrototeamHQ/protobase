import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions } from '@protobase/client'
import { Action, LinkedRecords, Page, RecordCard, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Action in a list/Disabled on the block, all or none, and its wording', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A to-do list, each line signing off the waits it links in one go, only once every one of them is ready: a wait too
// vague to sign holds its line back, with why and a link to ask again, and so does one whose checklist is not written
// yet; one filed before checklists has nothing to tick
const todos = resource('todos')
  .table('todos')
  .fields({ id: f.integer().readOnly().filterable().sortable(), text: f.text(), waits: f.json() })
  .primaryKey((r) => r.id)
const waits = resource('waits')
  .table('waits')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    title: f.text(),
    checklist: f.json().optional(),
    checked: f.json().optional(),
    unclear: f.text().optional(),
    listed: f.boolean(),
    state: f.enum(['waiting', 'approved']).filterable(),
  })
  .primaryKey((r) => r.id)

const views = [
  view<typeof todos>('todos').title((r) => r.text),
  view<typeof waits>('waits')
    .title((r) => r.title)
    .actions((a) => [
      a.update('approve', {
        label: 'Approve',
        when: "state = 'waiting'",
        confirm: 'Approve it?',
        inputs: (i) => [i.checklist('checked', { label: 'Checked', from: 'checklist' })],
        set: { checked: '{{checked}}', state: 'approved' },
      }),
      a.link('clearer', { label: 'Ask for a clearer request', to: { kind: 'record', resource: 'waits', key: '{{id}}' } }),
    ]),
]

const approve = Action({
  name: 'approve',
  count: false,
  all: true,
  title: '{{text}}',
  intro: 'Tick each detail you confirm. Only what you tick is covered.',
  inputs: { checked: { label: 'What you checked', help: 'Approve opens once every box is ticked.', empty: 'This wait came before checklists, so there is nothing to tick.' } },
  disable: [
    { when: 'NOT isNull(unclear)', reason: 'This ask is too vague to sign: {{unclear}}', offer: 'clearer' },
    { when: 'NOT listed', reason: 'Its checklist is not written yet; the answerer writes it on its next pass.' },
  ],
})

const line = (key: string) => RecordCard({ resource: 'todos', recordKey: key, children: LinkedRecords({ source: 'waits', reference: 'waits', children: approve }) })

const pages = [page('todo', Page({ title: 'To do', children: [line('1'), line('2'), line('3'), line('4')] }))]

const rows = () => ({
  todos: [
    { id: 1, text: 'Approve the billing release', waits: [1, 2] },
    { id: 2, text: 'Approve the key rotation', waits: [3] },
    { id: 3, text: 'Approve the mail move', waits: [4, 5] },
    { id: 4, text: 'Approve the old import', waits: [6] },
  ],
  waits: [
    { id: 1, title: 'Billing on the shop', checklist: ['The deploy is green', 'Prices match the plan'], checked: null, unclear: null, listed: true, state: 'waiting' },
    { id: 2, title: 'Billing on the portal', checklist: ['Prices match the plan'], checked: null, unclear: null, listed: true, state: 'waiting' },
    { id: 3, title: 'Rotate the key', checklist: [], checked: null, unclear: 'It does not say which key.', listed: true, state: 'waiting' },
    { id: 4, title: 'Move the mailboxes', checklist: ['The records point at the new host'], checked: null, unclear: null, listed: true, state: 'waiting' },
    { id: 5, title: 'Move the aliases', checklist: null, checked: null, unclear: null, listed: false, state: 'waiting' },
    { id: 6, title: 'Import the old orders', checklist: [], checked: null, unclear: null, listed: true, state: 'waiting' },
  ],
})

const permissions: Record<string, ResourcePermissions> = {
  todos: { read: true, create: false, update: false, delete: false, conditional: [] },
  waits: { read: true, create: false, update: true, delete: false, conditional: [] },
}

const ToDo = () => {
  const [api] = useState(() => fakeApi({ resources: [todos.toModel(), waits.toModel()], views: views.map((entry) => entry.toModel()), pages: pages.map((entry) => entry.toModel()), rows: rows(), permissions }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/todo" />
    </div>
  )
}

export const SignOff: StoryObj = { name: 'Sign off a line', render: () => <ToDo /> }

export const SignOffChecks: StoryObj = {
  ...SignOff,
  name: 'Sign off a line: disabled on the block with why, all or none, and its wording (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    // One Approve per line, in the page's order
    const [billing, vague, waiting, old] = await waitFor(() => {
      const found = canvas.getAllByRole('button', { name: 'Approve' })
      expect(found).toHaveLength(4)
      return found as [HTMLElement, HTMLElement, HTMLElement, HTMLElement]
    })
    // Too vague to sign: drawn disabled with why, still opening a dialog that says so and links to ask again
    expect(vague).toHaveAttribute('aria-disabled', 'true')
    expect(vague).toHaveAttribute('title', 'This ask is too vague to sign: It does not say which key.')
    await userEvent.click(vague)
    const explained = within(await body.findByRole('dialog', { name: 'Approve the key rotation' }))
    expect(explained.getByText('This ask is too vague to sign: It does not say which key.')).toBeInTheDocument()
    expect(explained.getByRole('link', { name: 'Ask for a clearer request' }).getAttribute('href')).toMatch(/\/waits\/3$/)
    await userEvent.click(explained.getByRole('button', { name: 'Close' }))
    // All or none: one wait of the line is ready, the other's checklist is not written yet
    expect(waiting).toHaveAttribute('aria-disabled', 'true')
    expect(waiting).toHaveAttribute('title', 'Its checklist is not written yet; the answerer writes it on its next pass.')
    // Nothing to tick: its own note, under the block's intro instead of the action's question
    expect(old).not.toHaveAttribute('aria-disabled')
    await userEvent.click(old)
    const nothing = within(await body.findByRole('dialog', { name: 'Approve the old import' }))
    expect(nothing.getByText('This wait came before checklists, so there is nothing to tick.')).toBeInTheDocument()
    expect(nothing.getByText('Tick each detail you confirm. Only what you tick is covered.')).toBeInTheDocument()
    expect(nothing.queryByText('Approve it?')).toBeNull()
    await userEvent.click(nothing.getByRole('button', { name: 'Cancel' }))
    // Every wait ready: the boxes shared once, under the block's label and help
    await userEvent.click(billing)
    const dialog = within(await body.findByRole('dialog', { name: 'Approve the billing release' }))
    expect(dialog.getByRole('group', { name: 'What you checked' })).toBeInTheDocument()
    expect(dialog.getByText('Approve opens once every box is ticked.')).toBeInTheDocument()
    for (const box of ['The deploy is green', 'Prices match the plan']) await userEvent.click(dialog.getByRole('checkbox', { name: box }))
    await userEvent.click(dialog.getByRole('button', { name: 'Approve' }))
    expect(await body.findByText('Approve: done on 2')).toBeInTheDocument()
  },
}

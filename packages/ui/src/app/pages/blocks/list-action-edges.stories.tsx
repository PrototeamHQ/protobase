import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions } from '@protobase/client'
import { Action, Page, RecordCard, RecordRepeater, RelatedList, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Action in a list/Label, title and none to run on', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A to-do list of steps, each signing off the waits it covers in one go: Approve without a count, its dialog titled
// by the step, and, when a wait is too vague to sign, Approve disabled with why beside a link to ask again
const steps = resource('steps')
  .table('steps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), text: f.text() })
  .primaryKey((r) => r.id)
const waits = resource('waits')
  .table('waits')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    step_id: f.relation('steps').filterable(),
    title: f.text(),
    checklist: f.json().optional(),
    checked: f.json().optional(),
    unclear: f.text().optional(),
    state: f.enum(['waiting', 'approved']).filterable(),
  })
  .primaryKey((r) => r.id)

const views = [
  view<typeof steps>('steps').title((r) => r.text),
  view<typeof waits>('waits')
    .title((r) => r.title)
    .actions((a) => [
      a.update('approve', {
        label: 'Approve',
        when: 'isNull(unclear)',
        otherwise: 'disable',
        reason: 'This ask is too vague to sign: ask for a clearer request.',
        confirm: 'Tick each detail you confirm. Only what you tick is covered.',
        inputs: (i) => [i.checklist('checked', { label: 'What you checked', from: 'checklist' })],
        set: { checked: '{{checked}}', state: 'approved' },
      }),
      a.link('clearer', { label: 'Ask for a clearer request', to: { kind: 'record', resource: 'waits', key: '{{id}}' }, when: "state = 'waiting' AND NOT isNull(unclear)" }),
    ]),
]

const step = (key: string) =>
  RecordCard({
    resource: 'steps',
    recordKey: key,
    children: RelatedList({
      reference: 'waits',
      target: 'step_id',
      filter: "state = 'waiting'",
      sort: ['id asc'],
      children: [Action({ name: 'approve', count: false, title: '{{text}}' }), RecordRepeater({ children: Action({ name: 'clearer' }) })],
    }),
  })

const pages = [page('todo', Page({ title: 'To do', children: [step('1'), step('2')] }))]

const rows = () => ({
  steps: [
    { id: 1, text: 'Approve the billing release' },
    { id: 2, text: 'Approve the key rotation' },
  ],
  waits: [
    { id: 1, step_id: 1, title: 'Billing on the shop', checklist: ['The deploy is green', 'Prices match the plan'], checked: null, unclear: null, state: 'waiting' },
    { id: 2, step_id: 1, title: 'Billing on the portal', checklist: ['Prices match the plan'], checked: null, unclear: null, state: 'waiting' },
    { id: 3, step_id: 2, title: 'Rotate the key', checklist: [], checked: null, unclear: 'It does not say which key.', state: 'waiting' },
  ],
})

const permissions: Record<string, ResourcePermissions> = {
  steps: { read: true, create: false, update: false, delete: false, conditional: [] },
  waits: { read: true, create: false, update: true, delete: false, conditional: [] },
}

const ToDo = () => {
  const [api] = useState(() => fakeApi({ resources: [steps.toModel(), waits.toModel()], views: views.map((entry) => entry.toModel()), pages: pages.map((entry) => entry.toModel()), rows: rows(), permissions }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/todo" />
    </div>
  )
}

export const ToDoList: StoryObj = { name: 'Sign off a step', render: () => <ToDo /> }

export const ToDoListChecks: StoryObj = {
  ...ToDoList,
  name: 'Sign off a step: no count, the step as the title, and why it cannot be signed (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    // The step too vague to sign keeps its Approve, disabled with why, beside a real link to ask again
    const clearer = await canvas.findByRole('link', { name: 'Ask for a clearer request' })
    expect(clearer.getAttribute('href')).toMatch(/\/waits\/3$/)
    const buttons = await waitFor(() => {
      const found = canvas.getAllByRole('button', { name: 'Approve' })
      expect(found).toHaveLength(2)
      return found
    })
    const [open, vague] = buttons as [HTMLElement, HTMLElement]
    expect(vague).toBeDisabled()
    expect(vague).toHaveAttribute('title', 'This ask is too vague to sign: ask for a clearer request.')
    // The other signs both of its waits off under its own text, its boxes shared once
    expect(open).toBeEnabled()
    await userEvent.click(open)
    const dialog = within(await body.findByRole('dialog', { name: 'Approve the billing release' }))
    expect(dialog.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual(['The deploy is green', 'Prices match the plan'])
    for (const box of ['The deploy is green', 'Prices match the plan']) await userEvent.click(dialog.getByRole('checkbox', { name: box }))
    await userEvent.click(dialog.getByRole('button', { name: 'Approve' }))
    expect(await body.findByText('Approve: done on 2')).toBeInTheDocument()
    // Signed off, the step's waits leave its list, and its button with them
    await waitFor(() => expect(canvas.getAllByRole('button', { name: 'Approve' })).toHaveLength(1))
    expect(canvas.getByRole('button', { name: 'Approve' })).toBeDisabled()
  },
}

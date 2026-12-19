import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Box, CardRow, DateField, Details, LinkedRecord, Page, Row, Show, Summary, Text, TextField, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Composed pages/Card row as a list', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A backlog's to-do list at the top of Today: one short line per thing only the captain can do, starting with the verb,
// and one button; why it is theirs, its task and since when open under the line. A plain list, not cards.

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text() })
  .primaryKey((r) => r.id)

const todos = resource('todos')
  .table('todos')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    text: f.text(),
    why: f.text().optional(),
    task_id: f.relation('tasks').optional(),
    since: f.timestamp().optional(),
    rank: f.integer().sortable(),
    done: f.boolean().filterable(),
  })
  .primaryKey((r) => r.id)

const tasksView = view<typeof tasks>('tasks').title((r) => r.title).names({ singular: 'Task', plural: 'Tasks' })
const todosView = view<typeof todos>('todos')
  .title((r) => r.text)
  .names({ singular: 'To-do', plural: 'To-dos' })
  .actions((a) => [a.update('sign_off', { label: 'Sign off', set: { done: true } })])

const line = Row({
  className: 'items-start gap-3',
  children: [
    Box({ className: 'mt-1 size-4 shrink-0 rounded-full border-2 border-border-strong' }),
    Details({
      className: 'min-w-0 flex-1',
      children: [
        Summary({ children: '{{text}}' }),
        Show({ when: 'why:*', children: Text({ className: 'text-sm text-muted-foreground', children: ['Why you: ', TextField({ source: 'why' })] }) }),
        Show({ when: 'task_id:*', children: LinkedRecord({ source: 'task_id', reference: 'tasks' }) }),
        Show({ when: 'since:*', children: Text({ className: 'text-sm text-muted-foreground', children: ['Waiting since ', DateField({ source: 'since', format: 'relative' })] }) }),
      ],
    }),
    Action({ name: 'sign_off', variant: 'secondary' }),
  ],
})

const today = page(
  'today',
  Page({
    title: 'Today',
    children: [CardRow({ title: 'To do', resource: 'todos', filter: 'done = false', sort: ['rank'], layout: 'list', empty: 'Nothing to do. The loop has what it needs from you.', children: line })],
  }),
)

const rows = () => ({
  tasks: [{ id: 3, title: 'Card trees' }],
  todos: [
    { id: 1, text: 'Approve the plan for card trees', why: 'Only you approve plans', task_id: 3, since: '2026-12-19T08:00:00Z', rank: 1, done: false },
    { id: 2, text: 'Answer which name the option gets', why: null, task_id: null, since: null, rank: 2, done: false },
    { id: 3, text: 'Merge the release', why: null, task_id: null, since: null, rank: 3, done: true },
  ],
})

const Today = ({ empty = false }: { empty?: boolean }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [tasks.toModel(), todos.toModel()],
      views: [tasksView.toModel(), todosView.toModel()],
      pages: [today.toModel()],
      rows: empty ? { tasks: [], todos: [] } : rows(),
    }),
  )
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/today" />
    </div>
  )
}

export const List: StoryObj = { name: 'To do', render: () => <Today /> }

export const Phone: StoryObj = { ...List, name: 'To do, on a phone', globals: { viewport: { value: 'mobile360' } } }

/** One line per open to-do in the list's order, its details under it, its button signing it off; nothing scrolls sideways. */
export const Checks: StoryObj = {
  ...List,
  name: 'To do (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = await canvas.findByRole('region', { name: 'To do' })
    const lines = await within(region).findAllByRole('listitem')
    expect(lines.map((item) => item.querySelector('summary')?.textContent)).toEqual(['Approve the plan for card trees', 'Answer which name the option gets'])
    expect(getComputedStyle(lines[0]!.parentElement!).overflowX).toBe('visible')
    expect(within(lines[0]!).getByRole('link', { name: 'Card trees' }).getAttribute('href')).toBe('/tasks/3')
    expect(within(lines[0]!).getByText(/Why you:/)).toBeInTheDocument()
    await userEvent.click(within(lines[1]!).getByRole('button', { name: 'Sign off' }))
    await waitFor(() => expect(within(region).getAllByRole('listitem')).toHaveLength(1))
  },
}

/** With nothing open, the list says so. */
export const Empty: StoryObj = {
  name: 'Nothing to do (checks)',
  render: () => <Today empty />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const quiet = await within(canvasElement).findByText('Nothing to do. The loop has what it needs from you.')
    await waitFor(() => expect(quiet).toBeVisible())
  },
}

/** On a phone the lines keep their button beside them, and the page scrolls, not the list. */
export const PhoneChecks: StoryObj = {
  ...Checks,
  name: 'To do, on a phone (checks)',
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', '!dev', 'phone'],
}

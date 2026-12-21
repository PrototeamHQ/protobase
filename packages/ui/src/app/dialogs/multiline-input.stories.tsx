import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Several lines', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Sending a task back with a note of several lines, which the call gets as typed, line breaks and all

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text() })
  .primaryKey((r) => r.id)
const model = tasks.toModel()

const tree = dialog('send_back', Dialog({ title: 'Send it back', children: [Input({ name: 'note', type: 'multiline', label: 'What should change', required: true })] })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'send_back', resource: 'tasks', tree, reads: compileReadPlan(tree, { models: { tasks: model }, root: 'tasks' }).plan }]

const tasksView = view<typeof tasks>('tasks')
  .names({ singular: 'Task', plural: 'Tasks' })
  .title((r) => r.title)
  .actions((a) => [a.flow('send_back', { label: 'Send back', steps: [{ dialog: 'send_back' }, { call: 'send-back', body: { id: '{{id}}', note: '{{@form.note}}' } }] })])

/** What the call posted. */
const posts: unknown[] = []

const TaskPage = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [tasksView.toModel()], rows: { tasks: [{ id: 5, title: 'Ship the report' }] }, dialogs }).client
    const invoke = async (_name: string, options?: InvokeOptions) => {
      posts.push(options?.body)
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/tasks/5" />
    </div>
  )
}

const open = async (canvasElement: HTMLElement) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Send back' }))
  return within(await within(document.body).findByRole('dialog', { name: 'Send it back' }))
}

/** The dialog as it opens. */
export const SendBack: StoryObj = { name: 'Send back', render: () => <TaskPage />, play: async ({ canvasElement }) => void (await open(canvasElement)) }

export const Checks: StoryObj = {
  render: () => <TaskPage />,
  name: 'A note of several lines keeps its line breaks, and Enter starts a new line (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const form = await open(canvasElement)
    const note = form.getByRole('textbox', { name: 'What should change' })
    expect(note.tagName).toBe('TEXTAREA')
    await userEvent.type(note, 'The totals are off.{enter}{enter}Check the tax line.')
    expect(posts).toEqual([])
    await userEvent.click(form.getByRole('button', { name: 'Send back' }))
    await waitFor(() => expect(posts).toEqual([{ id: 5, note: 'The totals are off.\n\nCheck the tax line.' }]))
  },
}

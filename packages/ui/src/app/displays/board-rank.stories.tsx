import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { f, resource, view, type ResourceModel, type ViewModel } from '@protobase/schema'
import { tasks, tasksView } from '../../../../../docs-examples/reference/ranked-board'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Ranked board', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@bikeshop.example', name: 'Pip', role: 'admin' })

const rows = () => ({
  tasks: [
    { id: 1, title: 'Order brake pads', status: 'todo', rank: 2 },
    { id: 2, title: 'Call Emma back', status: 'todo', rank: 1 },
    { id: 3, title: 'Price the winter service', status: 'todo', rank: 3 },
    { id: 4, title: 'Fix the stand clamp', status: 'doing', rank: 1 },
    { id: 5, title: 'Restock inner tubes', status: 'doing', rank: 2 },
    { id: 6, title: 'Clean the workshop', status: 'done', rank: 1 },
    { id: 7, title: 'Send October invoices', status: 'done', rank: 2 },
  ],
})

type Api = ReturnType<typeof fakeApi>

// With `meanwhile`, someone else changes the tasks once, after the board loaded and before the first drop saves.
type TeamProps = { meanwhile?: (api: Api) => Promise<unknown>; start?: string; teamView?: { toModel(): ViewModel }; functions?: (api: Api) => (name: string, options?: InvokeOptions) => Promise<unknown>; models?: ResourceModel[]; data?: Record<string, Record<string, unknown>[]> }
const Team = ({ meanwhile, start = '/tasks', teamView = tasksView, functions, models = [tasks.toModel()], data = rows() }: TeamProps) => {
  const [api] = useState(() => fakeApi({ resources: models, views: [teamView.toModel()], rows: data }))
  const [changed] = useState(() => ({ done: !meanwhile }))
  const client = {
    ...api.client,
    ...(functions && { invoke: functions(api) as typeof api.client.invoke }),
    batchWrite: async (ops: Parameters<typeof api.client.batchWrite>[0]) => {
      if (!changed.done) {
        changed.done = true
        await meanwhile!(api)
      }
      return api.client.batchWrite(ops)
    },
  }
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={start} workspace="Pip's bike shop" />
    </div>
  )
}

export const Tasks: StoryObj = { name: 'A board in rank order', render: () => <Team /> }

const column = (canvas: ReturnType<typeof within>, name: string) => canvas.findByRole('region', { name: new RegExp(`^${name}, \\d+$`) })
const titles = (region: HTMLElement) => within(region).queryAllByRole('link').map((link) => link.textContent)

// Space picks the focused card up, each arrow key moves it to the place it names, and Space drops it; each key waits
// for what the board tells a screen reader, so the next one lands once the board listens for it.
const moveByKeyboard = async (card: HTMLElement, steps: Array<[key: string, place: string]>) => {
  const announced = (text: string) => waitFor(() => expect(within(document.body).getByText(text, { exact: false, ignore: 'a, a *' })).toBeInTheDocument())
  card.focus()
  await userEvent.keyboard(' ')
  await announced('is over ')
  for (const [key, place] of steps) {
    await userEvent.keyboard(key)
    await announced(`is over ${place}.`)
  }
  await userEvent.keyboard(' ')
}

export const TasksPlaceChecks: StoryObj = {
  ...Tasks,
  name: 'A board in rank order, cards moved with the keyboard (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const todo = await column(canvas, 'todo')
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Order brake pads', 'Price the winter service']))
    // Its order is the rank's, so it has no sort
    expect(canvas.queryByRole('combobox', { name: 'Sort' })).toBeNull()
    // Up within its column
    await moveByKeyboard(within(todo).getAllByRole('link')[2]!, [['{ArrowUp}', 'todo, place 2 of 3']])
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Price the winter service', 'Order brake pads']))
    // To the second place of another column
    await moveByKeyboard(within(todo).getAllByRole('link')[0]!, [
      ['{ArrowRight}', 'doing, place 1 of 3'],
      ['{ArrowDown}', 'doing, place 2 of 3'],
    ])
    const doing = await column(canvas, 'doing')
    await waitFor(() => expect(titles(doing)).toEqual(['Fix the stand clamp', 'Call Emma back', 'Restock inner tubes']))
    await waitFor(() => expect(titles(todo)).toEqual(['Price the winter service', 'Order brake pads']))
    // Saved: the task's page says so
    await userEvent.click(within(doing).getByRole('link', { name: /Call Emma back/ }))
    await canvas.findByRole('heading', { name: 'Call Emma back' })
    expect(await canvas.findAllByText('doing')).not.toHaveLength(0)
  },
}

// Someone else moves Restock inner tubes to todo, just after Order brake pads
const restockToTodo = async (api: Api) => {
  await api.client.update('tasks', '3', { rank: 4 }, '*')
  await api.client.update('tasks', '5', { status: 'todo', rank: 3 }, '*')
}

export const TasksChangedMeanwhile: StoryObj = { name: 'A board someone else changes while you move a card', render: () => <Team meanwhile={restockToTodo} /> }

export const TasksRefusedChecks: StoryObj = {
  ...TasksChangedMeanwhile,
  name: 'A board in rank order, a drop refused because the column changed where it was dropped (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const todo = await column(canvas, 'todo')
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Order brake pads', 'Price the winter service']))
    await moveByKeyboard(within(todo).getAllByRole('link')[0]!, [['{ArrowDown}', 'todo, place 2 of 3']])
    // Refused, and the column shows the current order by itself, with no word of reloading
    const refusal = (await within(document.body).findByText('Call Emma back was not moved')).closest('[role="status"]')
    expect(refusal).not.toHaveTextContent(/reload|fetch it again/i)
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Order brake pads', 'Restock inner tubes', 'Price the winter service']))
    // The same move again saves
    await moveByKeyboard(within(todo).getAllByRole('link')[0]!, [['{ArrowDown}', 'todo, place 2 of 4']])
    expect(await within(document.body).findByText('Order changed')).toBeInTheDocument()
    await waitFor(() => expect(titles(todo)).toEqual(['Order brake pads', 'Call Emma back', 'Restock inner tubes', 'Price the winter service']))
  },
}

export const TasksUndoChecks: StoryObj = {
  ...Tasks,
  name: 'A board in rank order, a drop undone (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const todo = await column(canvas, 'todo')
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Order brake pads', 'Price the winter service']))
    await moveByKeyboard(within(todo).getAllByRole('link')[0]!, [
      ['{ArrowRight}', 'doing, place 1 of 3'],
      ['{ArrowDown}', 'doing, place 2 of 3'],
    ])
    const doing = await column(canvas, 'doing')
    await waitFor(() => expect(titles(doing)).toEqual(['Fix the stand clamp', 'Call Emma back', 'Restock inner tubes']))
    // Undo puts back its column and every rank the drop changed
    expect(await within(document.body).findByText('Moved to doing')).toBeInTheDocument()
    await userEvent.click(within(document.body).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Order brake pads', 'Price the winter service']))
    await waitFor(() => expect(titles(doing)).toEqual(['Fix the stand clamp', 'Restock inner tubes']))
  },
}

const handles = (grid: HTMLElement) => within(grid).getAllByRole('button', { name: /^Move / }).map((handle) => handle.getAttribute('aria-label')!.slice('Move '.length))

export const TableDragChecks: StoryObj = {
  name: 'The table in rank order, its rows dragged without Reorder (checks)',
  tags: ['play', '!dev'],
  render: () => <Team start="/tasks?display=table" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const grid = await canvas.findByRole('grid')
    await waitFor(() => expect(handles(grid).slice(0, 3)).toEqual(['Call Emma back', 'Fix the stand clamp', 'Clean the workshop']))
    expect(canvas.queryByRole('button', { name: 'Reorder' })).toBeNull()
    const handle = within(grid).getByRole('button', { name: 'Move Clean the workshop' })
    handle.focus()
    await userEvent.keyboard(' ')
    await waitFor(() => expect(within(document.body).getByText('is over row ', { exact: false })).toBeInTheDocument())
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    await waitFor(() => expect(within(document.body).getByText('is over row 1 of 7.', { exact: false })).toBeInTheDocument())
    await userEvent.keyboard(' ')
    await waitFor(() => expect(handles(grid).slice(0, 3)).toEqual(['Clean the workshop', 'Call Emma back', 'Fix the stand clamp']))
    expect(await within(document.body).findByText('Order changed')).toBeInTheDocument()
    await userEvent.click(within(document.body).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(handles(grid).slice(0, 3)).toEqual(['Call Emma back', 'Fix the stand clamp', 'Clean the workshop']))
    // Sorted another way, it is the list's own table again
    await userEvent.click(within(grid).getByRole('button', { name: 'Status' }))
    expect(await canvas.findByRole('button', { name: 'Reorder' })).toBeInTheDocument()
    expect(within(canvas.getByRole('grid')).queryAllByRole('button', { name: /^Move / })).toHaveLength(0)
  },
}

// A task that waits for another may not be ranked above it
const waitsFor: Record<string, string> = { 'Order brake pads': 'Fix the stand clamp' }
// The list's drop rule, an API function: a task dropped above the one it waits for lands just below it
const afterWhatItWaitsFor = (api: Api) => async (_name: string, { body }: InvokeOptions = {}) => {
  const { key, keys, index } = body as { key: number; keys: number[]; index: number }
  const titles = new Map((await api.client.list('tasks', { pageSize: 100 })).items.map((task) => [String(task.id), String(task.title)]))
  const title = titles.get(String(key))!
  const waited = waitsFor[title]
  const others = keys.filter((each) => String(each) !== String(key))
  const at = others.findIndex((each) => titles.get(String(each)) === waited)
  if (waited === undefined || at < index) return { index }
  return { index: at + 1, reason: `${title} waits for ${waited}.` }
}
const ruledView = view<typeof tasks>('tasks')
  .title((r) => r.title)
  .list((r) => ({ columns: [r.title, r.status], sort: [[r.rank, 'asc']], drag: { rank: true, rule: 'afterWhatItWaitsFor' } }))

export const TableRuleChecks: StoryObj = {
  name: 'The table in rank order, a drop its rule moves down (checks)',
  tags: ['play', '!dev'],
  render: () => <Team teamView={ruledView} functions={afterWhatItWaitsFor} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const grid = await canvas.findByRole('grid')
    await waitFor(() => expect(handles(grid).slice(0, 4)).toEqual(['Call Emma back', 'Fix the stand clamp', 'Clean the workshop', 'Order brake pads']))
    within(grid).getByRole('button', { name: 'Move Order brake pads' }).focus()
    await userEvent.keyboard(' ')
    await waitFor(() => expect(within(document.body).getByText('is over row ', { exact: false })).toBeInTheDocument())
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}')
    await waitFor(() => expect(within(document.body).getByText('is over row 1 of 7.', { exact: false })).toBeInTheDocument())
    await userEvent.keyboard(' ')
    // Dropped first, it lands below the task it waits for, and the warning says why
    expect(await within(document.body).findByText('Moved to place 3')).toBeInTheDocument()
    expect(within(document.body).getByText('Order brake pads waits for Fix the stand clamp.')).toBeInTheDocument()
    await waitFor(() => expect(handles(grid).slice(0, 4)).toEqual(['Call Emma back', 'Fix the stand clamp', 'Order brake pads', 'Clean the workshop']))
    expect(await within(document.body).findByText('Order changed')).toBeInTheDocument()
  },
}

// A task never ranks above an open task it is blocked by
const waitingTasks = tasks.position((r) => r.rank, { after: { resource: 'task_dependencies', field: 'task_id', key: 'depends_on_id', filter: 'type = "blocked-by"', while: 'status != "done"' } })
const taskDependencies = resource('task_dependencies')
  .table('task_dependencies')
  .fields({ task_id: f.relation('tasks').filterable(), type: f.text().filterable(), depends_on_id: f.relation('tasks').filterable() })
  .primaryKey((r) => [r.task_id, r.type, r.depends_on_id])
const waiting = () => ({ ...rows(), task_dependencies: [{ task_id: 3, type: 'blocked-by', depends_on_id: 2 }] })

export const DependenciesChecks: StoryObj = {
  name: 'A board in rank order, a card dropped above a task it depends on (checks)',
  tags: ['play', '!dev'],
  render: () => <Team models={[waitingTasks.toModel(), taskDependencies.toModel()]} data={waiting()} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const todo = await column(canvas, 'todo')
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Order brake pads', 'Price the winter service']))
    await moveByKeyboard(within(todo).getAllByRole('link')[2]!, [['{ArrowUp}', 'todo, place 2 of 3'], ['{ArrowUp}', 'todo, place 1 of 3']])
    // Dropped first, it lands below the task it waits for, and the warning says why
    expect(await within(document.body).findByText('Moved to place 2')).toBeInTheDocument()
    expect(within(document.body).getByText('Price the winter service depends on Call Emma back.')).toBeInTheDocument()
    await waitFor(() => expect(titles(todo)).toEqual(['Call Emma back', 'Price the winter service', 'Order brake pads']))
    expect(await within(document.body).findByText('Order changed')).toBeInTheDocument()
  },
}

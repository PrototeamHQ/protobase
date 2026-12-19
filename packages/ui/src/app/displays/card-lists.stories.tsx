import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type Client } from '@protobase/client'
import { CardTitle, Column, RecordsIterator, ReferenceManyField, Stat, Text } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Card lists', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@repairs.example', name: 'Pip', role: 'admin' })

const tasks = resource('tasks').table('tasks').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id)
const claims = resource('claims')
  .table('claims')
  .fields({ id: f.integer().readOnly(), task_id: f.relation('tasks').filterable(), who: f.text(), open: f.boolean().filterable() })
  .primaryKey((r) => r.id)

// Each task's card shows its two latest claims and how many are still open
const card = Column({
  children: [
    CardTitle({ source: 'title' }),
    ReferenceManyField({ reference: 'claims', target: 'task_id', perPage: 2, sort: ['id desc'], children: RecordsIterator({ children: Text({ className: 'text-xs', children: 'Claimed by {{who}}' }) }) }),
    Stat({ label: 'Open claims', resource: 'claims', filter: 'task_id = {{id}} AND open = true' }),
  ],
})

const titles = ['Broken lift', 'Squeaky door', 'Leaking tap', 'Flat tyre']

// The fake API, counting what each resource is read with: one read of claims per page of cards, never one per card
const Tasks = ({ reads }: { reads: Record<string, number> }) => {
  const [api] = useState(() => {
    const fake = fakeApi({
      resources: [tasks.toModel(), claims.toModel()],
      views: [view<typeof tasks>('tasks').title((r) => r.title).list((r, d) => ({ columns: [r.title], displays: [d.cards({ title: r.title }, { card })], default: 'cards' })).toModel(tasks.toModel())],
      rows: {
        tasks: titles.map((title, index) => ({ id: index + 1, title })),
        claims: [
          { id: 1, task_id: 1, who: 'Ann', open: false },
          { id: 2, task_id: 1, who: 'Bo', open: true },
          { id: 3, task_id: 1, who: 'Cy', open: true },
          { id: 4, task_id: 2, who: 'Di', open: true },
        ],
      },
    })
    const counted = (method: 'list' | 'search' | 'aggregate') => (resource: string, params: never) => {
      reads[`${method} ${resource}`] = (reads[`${method} ${resource}`] ?? 0) + 1
      return (fake.client[method] as (resource: string, params: never) => unknown)(resource, params)
    }
    return { client: { ...fake.client, list: counted('list'), search: counted('search'), aggregate: counted('aggregate') } as unknown as Client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/tasks" workspace="Repairs" />
    </div>
  )
}

export const CardLists: StoryObj = { name: 'Cards with related records and counts', render: () => <Tasks reads={{}} /> }

const reads: Record<string, number> = {}

export const CardListsChecks: StoryObj = {
  name: 'Cards with related records and counts (checks)',
  tags: ['play', '!dev'],
  render: () => <Tasks reads={reads} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const lift = (await canvas.findByRole('link', { name: 'Broken lift' })).closest('div')!
    // Each card shows its own latest claims, two at most, and its own count of open ones
    await waitFor(() => expect(within(lift).getByText('Claimed by Cy')).toBeTruthy())
    expect(within(lift).getByText('Claimed by Bo')).toBeTruthy()
    expect(within(lift).queryByText('Claimed by Ann')).toBeNull()
    expect(lift).toHaveTextContent('2')
    const door = canvas.getByRole('link', { name: 'Squeaky door' }).closest('div')!
    expect(within(door).getByText('Claimed by Di')).toBeTruthy()
    expect(within(canvas.getByRole('link', { name: 'Flat tyre' }).closest('div')!).queryByText(/Claimed by/)).toBeNull()
    // The page of cards read its claims once and counted them once, for every card together
    expect(reads['list claims']).toBe(1)
    expect(reads['aggregate claims']).toBe(1)
    expect(reads['search claims']).toBeUndefined()
  },
}

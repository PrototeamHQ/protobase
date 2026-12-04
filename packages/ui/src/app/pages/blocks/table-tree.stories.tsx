import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Page, Table, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const viewports = { phone390: { name: 'Phone 390', styles: { width: '390px', height: '844px' }, type: 'mobile' } } as const

const meta = { title: 'Composed pages/Table tree', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const steps = resource('steps')
  .table('steps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text().sortable(), status: f.enum(['open', 'done']), after_id: f.integer().filterable() })
  .primaryKey((r) => r.id)

const stepsView = view<typeof steps>('steps')
  .title((r) => r.title)
  .names({ singular: 'Step', plural: 'Steps' })
  .fields((r) => ({ status: r.status.valueLabels({ open: 'Open', done: 'Done' }) }))

// Each step under the step it waits for
const plan = page('plan', Page({ title: 'Plan', children: Table({ title: 'Steps', resource: 'steps', columns: ['title', 'status'], parent: 'after_id', sort: ['title asc'], limit: 50 }) }))

const rows = () => ({
  steps: [
    { id: 1, title: 'Record each change once', status: 'done', after_id: null },
    { id: 2, title: 'Batch the change writes', status: 'open', after_id: 1 },
    { id: 3, title: 'Drop the old change table', status: 'open', after_id: 2 },
    { id: 4, title: 'Index the change log by record', status: 'open', after_id: 1 },
    { id: 5, title: 'Measure the write load', status: 'open', after_id: null },
    { id: 6, title: 'A step waiting on one outside the list', status: 'open', after_id: 99 },
  ],
})

const Plan = () => {
  const [api] = useState(() => fakeApi({ resources: [steps.toModel()], views: [stepsView.toModel()], pages: [plan.toModel()], rows: rows() }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/plan" />
    </div>
  )
}

export const Desktop: StoryObj = { name: 'At desktop width', render: () => <Plan /> }

export const Phone: StoryObj = { name: 'At phone width', globals: { viewport: { value: 'phone390' } }, render: () => <Plan /> }

/** Each step under the one it waits for, siblings in the table's order, and folding a step hides what sits under it. */
export const Folding: StoryObj = {
  ...Desktop,
  name: 'Folding (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const titles = () => [...canvasElement.querySelectorAll('[role=grid] [role=row]')].slice(1).map((row) => row.querySelector('[role=cell]')?.textContent)
    await waitFor(() =>
      expect(titles()).toEqual(['A step waiting on one outside the list', 'Measure the write load', 'Record each change once', 'Batch the change writes', 'Drop the old change table', 'Index the change log by record']),
    )
    // The page draws out of sight until its data has come, so the button is waited for until it can be seen
    await userEvent.click(await canvas.findByRole('button', { name: 'Hide the rows under Record each change once' }))
    await waitFor(() => expect(titles()).toEqual(['A step waiting on one outside the list', 'Measure the write load', 'Record each change once']))
  },
}

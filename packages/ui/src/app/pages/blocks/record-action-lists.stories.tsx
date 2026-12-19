import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { compileReadPlan, Field, RecordRepeater, RelatedList, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import type { ProjectUi } from '../project-ui'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Record page/Actions and lists', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// An approval request whose record page lists what was decided on it: its Approve action writes a decision, which the
// page's list of decisions shows once the action ran

const requests = resource('requests')
  .table('requests')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text() })
  .primaryKey((r) => r.id)

const decisions = resource('decisions')
  .table('decisions')
  .fields({ id: f.integer().readOnly().filterable().sortable(), request_id: f.relation('requests').filterable(), outcome: f.text() })
  .primaryKey((r) => r.id)

const requestsView = view<typeof requests>('requests')
  .title((r) => r.title)
  .actions((a) => [a.create('approve', { resource: 'notes', values: {}, label: 'Approve' })])
  .layout((r) => [
    l.section('Request', [r.title]),
    l.blocks(RelatedList({ reference: 'decisions', target: 'request_id', empty: 'No decisions yet.', children: RecordRepeater({ children: Field({ source: 'outcome', label: false }) }) })),
  ])

const models = { requests: requests.toModel(), decisions: decisions.toModel() }

// The server plans each block tree for its caller; the fake one serves the views as given, so the story plans them as the server would
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'requests' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })

const ui: ProjectUi = {
  actions: {
    approve: async ({ client, recordKey }) => {
      await client.create('decisions', { request_id: Number(recordKey), outcome: 'Approved' })
    },
  },
}

const RequestPage = () => {
  const [api] = useState(() => fakeApi({ resources: Object.values(models), views: [withPlans(requestsView.toModel())], rows: { requests: [{ id: 1, title: 'Buy a laptop' }], decisions: [] } }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl="/requests/1" ui={ui} />
    </div>
  )
}

export const ActionAndList: StoryObj = { name: 'An action that adds to a list on the page', render: () => <RequestPage /> }

/** Approve writes a decision through the decisions resource, and the page's list of decisions shows it without a reload. */
export const Checks: StoryObj = {
  ...ActionAndList,
  name: 'An action that adds to a list on the page (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('No decisions yet.')
    await userEvent.click(canvas.getByRole('button', { name: 'Approve' }))
    expect(await canvas.findByText('Approved')).toBeTruthy()
    expect(canvas.queryByText('No decisions yet.')).toBeNull()
  },
}

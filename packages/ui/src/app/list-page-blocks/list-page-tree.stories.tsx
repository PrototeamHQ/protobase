import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { ListDisplay, ListFilters, ListHeader, ListPage, ListSearch, ListTable, Row } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Page tree', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@repairs.example', name: 'Pip', role: 'admin' })

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), state: f.enum(['open', 'done']).filterable() })
  .primaryKey((r) => r.id)
  .search((r) => [r.title])

// The filters under the table, and the search beside the title, of the same blocks the default page is made of
const filtersAtTheBottom = ListPage({
  children: [Row({ className: 'items-end justify-between gap-4', children: [ListHeader({}), ListSearch({})] }), ListDisplay({}), ListFilters({})],
})

const Tickets = () => {
  const [api] = useState(() =>
    fakeApi({
      resources: [tickets.toModel()],
      views: [
        view<typeof tickets>('tickets')
          .title((r) => r.title)
          .list((r) => ({ columns: [r.title, r.state] }))
          .filters((r, w) => [w.facets(r.state)])
          .listPage(filtersAtTheBottom)
          .toModel(tickets.toModel()),
      ],
      rows: {
        tickets: [
          { id: 1, title: 'Broken lift', state: 'open' },
          { id: 2, title: 'Squeaky door', state: 'done' },
        ],
      },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/tickets" workspace="Repairs" />
    </div>
  )
}

export const FiltersAtTheBottom: StoryObj = { name: 'Filters under the table', render: () => <Tickets /> }

export const FiltersAtTheBottomChecks: StoryObj = {
  ...FiltersAtTheBottom,
  name: 'Filters under the table (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const grid = await canvas.findByRole('grid')
    // The filters draw where the tree places them, under the table
    // The State filter's menu button, not the State column's own menu
    const state = canvas.getAllByRole('button', { name: /^State/ }).find((button) => button.getAttribute('aria-haspopup') === null)!
    expect(grid.compareDocumentPosition(state) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The search sits beside the title, once: the filters leave it out where the page places it
    const searches = canvas.getAllByRole('textbox', { name: /search/i })
    expect(searches).toHaveLength(1)
    expect(searches[0]!.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

// Tickets sorted by hand, whose page places its own table and no ListDisplay, though the view has cards too
const ordered = resource('ordered_tickets')
  .table('ordered_tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), position: f.integer().sortable() })
  .primaryKey((r) => r.id)
  .position((r) => r.position)

const TableOnly = () => {
  const [api] = useState(() =>
    fakeApi({
      resources: [ordered.toModel()],
      views: [
        view<typeof ordered>('ordered_tickets')
          .title((r) => r.title)
          .list((r, d) => ({ columns: [r.title], displays: [d.cards({ title: r.title }, { label: 'Cards' })] }))
          .listPage(ListPage({ children: [ListHeader({}), ListTable({})] }))
          .toModel(ordered.toModel()),
      ],
      rows: { ordered_tickets: [{ id: 1, title: 'Broken lift', position: 1 }, { id: 2, title: 'Squeaky door', position: 2 }] },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/ordered_tickets" workspace="Repairs" />
    </div>
  )
}

/** A page of its own table alone offers Reorder, and sorting by hand shows its records in their order in that table. */
export const TableOnlyChecks: StoryObj = {
  name: 'Its own table alone, sorted by hand (checks)',
  render: () => <TableOnly />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await within(await canvas.findByRole('grid')).findByText('Squeaky door')).toBeVisible()
    await userEvent.click(await canvas.findByRole('button', { name: 'Reorder' }))
    expect(await canvas.findByText('Broken lift')).toBeVisible()
    expect(canvas.getByText('Squeaky door')).toBeVisible()
  },
}

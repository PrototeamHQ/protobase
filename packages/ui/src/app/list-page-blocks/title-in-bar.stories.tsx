import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Title in the top bar', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@repairs.example', name: 'Pip', role: 'admin' })

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), state: f.enum(['open', 'done']).filterable(), position: f.integer().sortable() })
  .primaryKey((r) => r.id)
  .position((r) => r.position)
  .search((r) => [r.title])

const Tickets = ({ tabs = false }: { tabs?: boolean }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [tickets.toModel()],
      views: [
        view<typeof tickets>('tickets')
          .names({ singular: 'Ticket', plural: 'Tickets' })
          .title((r) => r.title)
          .list((r, d) => ({ columns: [r.title, r.state], displays: [d.cards({ title: r.title }, { label: 'Cards' })] }))
          .filters((r, w) => [w.facets(r.state)])
          .toModel(tickets.toModel()),
      ],
      ...(tabs && { bottomBar: { label: 'Repairs', items: [{ kind: 'resource' as const, resource: 'tickets', label: 'Tickets' }] } }),
      rows: {
        tickets: [
          { id: 1, title: 'Broken lift', state: 'open', position: 1 },
          { id: 2, title: 'Squeaky door', state: 'done', position: 2 },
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

const heading = (canvasElement: HTMLElement) => within(canvasElement).findByRole('heading', { level: 1, name: 'Tickets' })
const middle = (element: HTMLElement) => {
  const { top, height } = element.getBoundingClientRect()
  return top + height / 2
}

export const OnAPhone: StoryObj = { name: 'On a phone', globals: { viewport: { value: 'mobile1' } }, render: () => <Tickets /> }

/** The bar shows the title, so its place holds the page's buttons in one row, those without room in a menu. */
export const OnAPhoneChecks: StoryObj = {
  ...OnAPhone,
  name: 'On a phone (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await heading(canvasElement)).toHaveClass('sr-only')
    const row = [canvas.getByRole('button', { name: /^Display:/ }), canvas.getByRole('button', { name: 'Filters' }), canvas.getByRole('button', { name: 'Actions' }), canvas.getByRole('link', { name: 'New ticket' })]
    for (const button of row) expect(middle(button)).toBeCloseTo(middle(row[0]!), 0)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth)
    expect(row[3]).toHaveAttribute('href', expect.stringContaining('/tickets/'))

    // Filters opens the same sheet, and counts what is active
    await userEvent.click(row[1]!)
    const sheet = within(await within(document.body).findByRole('dialog', { name: 'Filters' }))
    expect(sheet.getByText('State')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Filters' })).toBeNull())

    // What does not fit runs from the menu, its dialog staying open once the menu is gone
    expect(canvas.queryByRole('button', { name: 'Export' })).toBeNull()
    await userEvent.click(row[2]!)
    const menu = within(await within(document.body).findByRole('menu', { name: 'Actions' }))
    expect(menu.getByRole('menuitem', { name: 'Export' })).toBeVisible()
    await userEvent.click(menu.getByRole('menuitem', { name: 'Import' }))
    expect(await within(document.body).findByRole('dialog', { name: /import/i })).toBeVisible()
  },
}

/** The first tab's bar leads with the app's logo and not the title, so the page keeps its heading. */
export const FirstTabChecks: StoryObj = {
  name: 'On the first tab of a phone (checks)',
  tags: ['play', 'phone', '!dev'],
  render: () => <Tickets tabs />,
  play: async ({ canvasElement }) => {
    expect(await heading(canvasElement)).not.toHaveClass('sr-only')
    expect(within(canvasElement).getByRole('button', { name: 'Filters' })).toHaveTextContent('Filters')
  },
}

export const OnADesktopChecks: StoryObj = {
  name: 'On a desktop (checks)',
  tags: ['play', '!dev'],
  render: () => <Tickets />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const title = await heading(canvasElement)
    expect(title).not.toHaveClass('sr-only')
    for (const name of ['Reorder', 'Import', 'Export']) {
      const button = canvas.getByRole('button', { name })
      expect(button).toHaveTextContent(name)
      expect(middle(button)).toBeCloseTo(middle(title), 0)
    }
    expect(canvas.getByRole('link', { name: 'New ticket' })).toHaveTextContent('New ticket')
    expect(canvas.queryByRole('button', { name: 'Actions' })).toBeNull()
  },
}

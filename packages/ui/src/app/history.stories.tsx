import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, spyOn, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type Client, type HistoryChange, type HistoryPage, type ResourcePermissions } from '@protobase/client'
import { f, l, resource, view } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'

const meta = { title: 'Record page/History', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const tickets = resource('tickets')
  .table('tickets')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    title: f.text(),
    status: f.enum(['open', 'in_progress', 'done']),
    iban: f.text().optional().sensitive(),
  })
  .primaryKey((r) => r.id)
  .history()

const statusLabels = { open: 'Open', in_progress: 'In progress', done: 'Done' }

// Without a layout, the record page ends with History by itself
const plainView = view<typeof tickets>('tickets').title((r) => r.title).names({ singular: 'Ticket', plural: 'Tickets' }).fields((r) => ({ status: r.status.valueLabels(statusLabels) }))

const laidOutView = plainView.layout((r) => [l.section('Ticket', [r.title, r.status, r.iban]), l.history('Changes', { limit: 2 })])

const tabbedView = plainView.layout((r) => [l.tab('Ticket', [l.section('Ticket', [r.title, r.status, r.iban])]), l.tab('Past', [l.history('Changes', { limit: 2 })])])

const before = { id: 1, title: 'Flat tyre', status: 'open', iban: null }
const history: Record<string, HistoryChange[]> = {
  'tickets/1': [
    { id: '1', at: '2026-10-14T09:12:00.000Z', operation: 'create', changed: [], after: before, actor: { id: 'u1', name: 'Ada Lovelace' }, databaseRole: 'app' },
    { id: '2', at: '2026-10-15T10:30:00.000Z', operation: 'update', changed: ['status'], before, after: { ...before, status: 'in_progress' }, actor: { id: 'u1', name: 'Ada Lovelace' }, databaseRole: 'app' },
    { id: '3', at: '2026-10-16T22:05:00.000Z', operation: 'update', changed: ['iban'], before: { ...before, status: 'in_progress' }, after: { ...before, status: 'in_progress' }, actor: null, databaseRole: 'billing_sync' },
  ],
}

const rows = { tickets: [{ id: 1, title: 'Flat tyre', status: 'in_progress', iban: 'NL91ABNA0417164300' }] }
const permissions: Record<string, ResourcePermissions> = { tickets: { read: true, create: true, update: true, delete: false, conditional: [] } }

type Pages = (answer: () => Promise<HistoryPage>) => Promise<HistoryPage>
// Later than the one change a link names
const slowPages: Pages = async (answer) => {
  await new Promise((resolve) => setTimeout(resolve, 600))
  return answer()
}
// As when the last changes are all of fields the reader may not see
const emptyPages: Pages = async () => ({ items: [], nextPageToken: '' })

const Tickets = ({ laidOut = false, view: shownAs = laidOut ? laidOutView : plainView, at = '/tickets/1', pages = (answer) => answer() }: { laidOut?: boolean; view?: typeof plainView; at?: string; pages?: Pages }) => {
  const [client] = useState((): Client => {
    const { client: api } = fakeApi({ resources: [tickets.toModel()], views: [shownAs.toModel()], rows, permissions, history })
    return { ...api, history: (resource, key, options) => (options?.transaction === undefined ? pages(() => api.history(resource, key, options)) : api.history(resource, key, options)) }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={at} />
    </div>
  )
}

const section = async (canvasElement: HTMLElement, title: string) => within((await within(canvasElement).findByRole('heading', { name: title })).closest('section')!)

export const WhoChangedWhat: StoryObj = {
  tags: ['play'],
  render: () => <Tickets />,
  play: async ({ canvasElement }) => {
    const changes = await section(canvasElement, 'History')
    const items = await changes.findAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Database (billing_sync) changed'),
      expect.stringContaining('Ada Lovelace changed'),
      expect.stringContaining('Ada Lovelace created this'),
    ])
    // A sensitive field is named, never shown; other fields show before and after as the view labels them
    expect(items[0]!.textContent).toContain('Ibanchanged')
    expect(items[1]!.textContent).toContain('StatusOpen → In progress')
  },
}

export const ASaveShowsUp: StoryObj = {
  tags: ['play'],
  render: () => <Tickets laidOut />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const changes = await section(canvasElement, 'Changes')
    expect(await changes.findAllByRole('listitem')).toHaveLength(2)
    await userEvent.click(changes.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(changes.getAllByRole('listitem')).toHaveLength(3))
    const title = await canvas.findByDisplayValue('Flat tyre')
    await userEvent.clear(title)
    await userEvent.type(title, 'Flat tyre, front wheel')
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(changes.getAllByRole('listitem')[0]!.textContent).toContain('Story User changed'), { timeout: 5000 })
    expect(changes.getAllByRole('listitem')[0]!.textContent).toContain('TitleFlat tyre → Flat tyre, front wheel')
  },
}

/** A link to one change opens the record with that change marked, also when it is further back than the first page. */
export const AtOneChange: StoryObj = {
  tags: ['play'],
  render: () => <Tickets laidOut at="/tickets/1?change=1" />,
  play: async ({ canvasElement }) => {
    const changes = await section(canvasElement, 'Changes')
    const linked = await waitFor(() => changes.getAllByRole('listitem').find((item) => item.getAttribute('aria-current') === 'true')!)
    expect(linked).toHaveTextContent('Ada Lovelace created this')
    expect(linked).toBeVisible()
    await userEvent.click(changes.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(changes.getAllByRole('listitem')).toHaveLength(3))
    expect(changes.getAllByRole('listitem').filter((item) => item.getAttribute('aria-current') === 'true')).toHaveLength(1)
  },
}

/** The page scrolls to that change once, also when the changes around it arrive after it, and not again when more of them are shown. */
export const AtOneChangeBeforeTheRest: StoryObj = {
  tags: ['play'],
  beforeEach: () => void spyOn(Element.prototype, 'scrollIntoView'),
  render: () => <Tickets laidOut at="/tickets/1?change=1" pages={slowPages} />,
  play: async ({ canvasElement }) => {
    const scrolled = () => (Element.prototype.scrollIntoView as unknown as { mock: { contexts: Element[] } }).mock.contexts.filter((element) => element.tagName === 'LI')
    const changes = await section(canvasElement, 'Changes')
    await waitFor(() => expect(changes.getAllByRole('listitem')).toHaveLength(3), { timeout: 5000 })
    await waitFor(() => expect(scrolled().map((element) => element.getAttribute('aria-current'))).toEqual(['true']))
    await userEvent.click(changes.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(changes.queryByRole('button', { name: 'Show more' })).toBeNull(), { timeout: 5000 })
    expect(scrolled()).toHaveLength(1)
  },
}

const linkedIn = (changes: Awaited<ReturnType<typeof section>>) => changes.queryAllByRole('listitem', { current: true }).map((item: HTMLElement) => item.textContent)

/** That change shows when none of the last ones may be seen. */
export const AtOneChangeAlone: StoryObj = {
  tags: ['play'],
  render: () => <Tickets laidOut at="/tickets/1?change=1" pages={emptyPages} />,
  play: async ({ canvasElement }) => {
    const changes = await section(canvasElement, 'Changes')
    await waitFor(() => expect(linkedIn(changes)).toEqual([expect.stringContaining('Ada Lovelace created this')]))
    expect(changes.queryByText('No changes kept yet.')).toBeNull()
  },
}

/** A history in another tab still marks that change once its tab is opened. */
export const AtOneChangeInATab: StoryObj = {
  tags: ['play'],
  render: () => <Tickets view={tabbedView} at="/tickets/1?change=1" />,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('tab', { name: 'Past' }))
    const changes = await section(canvasElement, 'Changes')
    await waitFor(() => expect(linkedIn(changes)).toEqual([expect.stringContaining('Ada Lovelace created this')]))
  },
}

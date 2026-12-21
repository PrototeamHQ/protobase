import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { RecordActions, RecordColumns, RecordMain, RecordNotices, RecordPage, RecordSidebar, RecordSummary, RecordTab, RecordTabs, RecordSection, RecordTitle, SaveControls, SidebarFields } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Page tree', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@repairs.example', name: 'Pip', role: 'admin' })

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), state: f.enum(['open', 'done']), notes: f.text().optional() })
  .primaryKey((r) => r.id)

// The Summary above the actions, and the record's sections on two tabs, of the same blocks the default page is made of
const arranged = RecordPage({
  children: [
    RecordTitle({}),
    RecordNotices({}),
    RecordColumns({
      children: [
        RecordMain({
          children: [
            RecordTabs({ children: [RecordTab({ title: 'Issue', children: RecordSection({ title: 'Issue', fields: ['title', 'state'] }) }), RecordTab({ title: 'Notes', children: RecordSection({ title: 'Notes', fields: ['notes'] }) })] }),
            SidebarFields({ fields: ['state'] }),
          ],
        }),
        RecordSidebar({ children: [SaveControls({}), RecordSummary({}), RecordActions({})] }),
      ],
    }),
  ],
})

const Ticket = () => {
  const [api] = useState(() =>
    fakeApi({
      resources: [tickets.toModel()],
      views: [view<typeof tickets>('tickets').title((r) => r.title).recordPage(arranged).toModel(tickets.toModel())],
      rows: { tickets: [{ id: 1, title: 'Broken lift', state: 'open', notes: 'Stuck on the third floor' }] },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/tickets/1" workspace="Repairs" />
    </div>
  )
}

export const Arranged: StoryObj = { name: 'Summary above the actions, sections on tabs', render: () => <Ticket /> }

export const ArrangedChecks: StoryObj = {
  ...Arranged,
  name: 'Summary above the actions, sections on tabs (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const summary = await canvas.findByText('Summary')
    // The sidebar draws its blocks in the tree's order
    const remove = canvas.getByRole('button', { name: 'Delete' })
    expect(summary.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The tabs are links to the record's address with ?tab=
    expect(canvas.getByRole('link', { name: 'Notes' }).getAttribute('href')).toMatch(/\/tickets\/1\?tab=Notes$/)
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Field, FocusActions, FocusNotice, FocusPage, FocusPanel, FocusSlot, InPlaceForm, SearchPicker, Show, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { f, resource, view, type ViewModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Focus page from blocks', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A go waiting on someone, reviewed on its focus page with no component of the app's own: what it does fills the
// surface, its decision is the view's own actions in the bar, its files are picked in a panel, each a link to its page,
// and a note is made in another panel beside it

const gos = resource('gos')
  .table('gos')
  .fields({ id: f.integer().readOnly().filterable().sortable(), item: f.text(), reason: f.text(), state: f.enum(['waiting', 'met']).default('waiting') })
  .primaryKey((r) => r.id)

const goFiles = resource('go_files')
  .table('go_files')
  .fields({ id: f.integer().readOnly().filterable().sortable(), go_id: f.relation('gos').filterable(), name: f.text(), verdict: f.enum(['approved', 'changes_requested']).optional() })
  .primaryKey((r) => r.id)

const goNotes = resource('go_notes')
  .table('go_notes')
  .fields({ id: f.integer().readOnly().filterable().sortable(), go_id: f.relation('gos').filterable(), body: f.text(), stage: f.text().optional() })
  .primaryKey((r) => r.id)
// The stage a note was written at is no answer of its create form, which the panel sends from the go
const goNotesView = view<typeof goNotes>('go_notes').fields((r) => ({ stage: r.stage.notOnCreate() }))

const review = FocusPage({
  label: '{{item}}',
  children: [
    FocusActions({ names: ['approve'] }),
    FocusSlot({ zone: 'primary', children: Action({ name: 'request_changes' }) }),
    Show({ when: "state = 'met'", children: FocusNotice({ level: 'info', children: 'Decided. Nothing else to do.' }) }),
    Field({ source: 'reason' }),
    FocusPanel({ name: 'files', title: 'Files', opener: 'mode', children: SearchPicker({ resource: 'go_files', filter: 'go_id = {{@root.id}}', sort: ['id'], label: 'name', detail: 'verdict', search: 'Find a file' }) }),
    FocusPanel({ name: 'note', title: 'Add a note', opener: 'secondary', children: InPlaceForm({ resource: 'go_notes', submit: 'Add note', fields: ['body'], values: { go_id: '{{id}}', stage: '{{state}}' } }) }),
  ],
})

const gosView = view<typeof gos>('gos')
  .names({ singular: 'Go', plural: 'Gos' })
  .title((r) => r.item)
  .record({ focus: true, tree: review })
  .actions((a) => [
    a.update('approve', { label: 'Approve', set: { state: 'met' }, when: "state = 'waiting'" }),
    a.update('request_changes', { label: 'Request changes', set: { state: 'met' }, when: "state = 'waiting'" }),
    a.update('reopen', { label: 'Reopen', set: { state: 'waiting' }, when: "state = 'met'" }),
  ])

const filesView = view<typeof goFiles>('go_files').title((r) => r.name).fields((r) => ({ verdict: r.verdict.valueLabels({ approved: 'Approved', changes_requested: 'Changes requested' }) }))

const models = { gos: gos.toModel(), go_files: goFiles.toModel(), go_notes: goNotes.toModel() }

// The server plans the focus tree for its caller; the fake one serves the views as given, so the story plans it as the server would
const withPlan = (model: ViewModel): ViewModel => {
  const page = model.record
  if (!page || !('tree' in page)) return model
  return { ...model, record: { ...page, reads: compileReadPlan(page.tree as LayoutNode, { models, root: 'gos' }).plan } }
}

const rows = () => ({
  gos: [{ id: 1, item: 'Ship the release', reason: 'Lands the new billing page for every customer.', state: 'waiting' }],
  go_files: [
    { id: 1, go_id: 1, name: 'plan.md', verdict: 'approved' },
    { id: 2, go_id: 1, name: 'preview.html', verdict: null },
  ],
  go_notes: [],
})

const GoPage = ({ onApi }: { onApi?: (api: ReturnType<typeof fakeApi>) => void }) => {
  const [api] = useState(() => {
    const made = fakeApi({ resources: Object.values(models), views: [withPlan(gosView.toModel()), filesView.toModel(), goNotesView.toModel()], rows: rows() })
    onApi?.(made)
    return made
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/gos/1" workspace="Releases" />
    </div>
  )
}

export const FocusTree: StoryObj = { name: 'A go reviewed on a focus page of blocks', render: () => <GoPage /> }

let shown: ReturnType<typeof fakeApi> | undefined

/**
 * The tree's label names the page, the view's declared actions it names sit in the bar by name, and the others behind
 * "..."; each panel opens by a real link to the record's address with `?panel=`, the picker's files are links to their
 * pages, and a note made in place is sent with the go's key and stage. Approving shows the tree's notice.
 */
export const Checks: StoryObj = {
  name: 'A go reviewed on a focus page of blocks (checks)',
  tags: ['play', '!dev'],
  render: () => <GoPage onApi={(api) => (shown = api)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByRole('region', { name: 'Ship the release' })
    const bar = within(canvas.getByRole('group', { name: 'Page tools' }))
    expect(await canvas.findByText('Lands the new billing page for every customer.')).toBeVisible()
    // The declared action the tree names in the bar by name, and the one it places as the page's primary button; Reopen
    // does not apply yet
    expect(await bar.findByRole('button', { name: 'Approve' })).toBeVisible()
    expect(await bar.findByRole('button', { name: 'Request changes' })).toBeVisible()
    expect(bar.queryByRole('button', { name: 'Reopen' })).toBeNull()

    // A panel is a link away, and its files are links to their own pages
    const files = bar.getByRole('link', { name: 'Files' })
    expect(files).toHaveAttribute('href', '/gos/1?panel=files')
    await userEvent.click(files)
    const panel = within(await canvas.findByRole('complementary', { name: 'Files' }))
    const plan = await panel.findByRole('option', { name: /plan\.md/ })
    expect(plan).toHaveAttribute('href', '/go_files/1')
    expect(within(plan).getByText('Approved')).toBeVisible()
    expect(panel.getByRole('option', { name: /preview\.html/ })).toHaveAttribute('href', '/go_files/2')
    expect(bar.getByRole('link', { name: 'Files' })).toHaveAttribute('href', '/gos/1')

    // A note made in place, with the go's key, and the form starts again
    await userEvent.click(bar.getByRole('link', { name: 'Add a note' }))
    const note = within(await canvas.findByRole('complementary', { name: 'Add a note' }))
    await userEvent.type(await note.findByRole('textbox', { name: /Body/ }), 'Check the totals first.')
    await userEvent.click(note.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(shown!.rows.go_notes).toHaveLength(1))
    expect(shown!.rows.go_notes![0]).toMatchObject({ body: 'Check the totals first.' })
    expect(String(shown!.rows.go_notes![0]!.go_id)).toBe('1')
    expect(shown!.rows.go_notes![0]!.stage).toBe('waiting')
    expect(await note.findByRole('textbox', { name: /Body/ })).toHaveValue('')

    // The decision is the view's own action, and the tree's notice follows what it changed
    await userEvent.click(bar.getByRole('button', { name: 'Approve' }))
    expect(await canvas.findByText('Decided. Nothing else to do.')).toBeVisible()
    await waitFor(() => expect(bar.queryByRole('button', { name: 'Approve' })).toBeNull())
  },
}

/**
 * On a phone the bar keeps what must stay: the action shown by name moves behind "...", the page's primary button to a
 * bar at the bottom, in reach of the thumb, and a panel covers the screen.
 */
export const PhoneChecks: StoryObj = {
  name: 'A go reviewed on a focus page of blocks, on a phone (checks)',
  tags: ['play', '!dev', 'phone'],
  render: () => <GoPage />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = await canvas.findByRole('region', { name: 'Ship the release' })
    const bar = within(canvas.getByRole('group', { name: 'Page tools' }))
    const primary = await within(page).findByRole('button', { name: 'Request changes' })
    expect(bar.queryByRole('button', { name: 'Request changes' })).toBeNull()
    expect(primary.getBoundingClientRect().bottom).toBeGreaterThan(window.innerHeight / 2)
    expect(bar.queryByRole('button', { name: 'Approve' })).toBeNull()
    await userEvent.click(within(document.body).getAllByRole('button', { name: 'More' })[0]!)
    expect(await within(document.body).findByRole('menuitem', { name: 'Approve' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(page).getByRole('link', { name: 'Files' }))
    const panel = await canvas.findByRole('complementary', { name: 'Files' })
    expect(panel.getBoundingClientRect().width).toBeGreaterThan(window.innerWidth - 2)
  },
}

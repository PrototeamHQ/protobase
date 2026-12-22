import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { EditField, FocusPage, FocusSlot, RelatedList, Show, ShownFile, Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { f, resource, view, type ViewModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A go's files reviewed one at a time, each file's verdict edited in place as buttons side by side: "Changes requested"
// asks for a note, which saves with it; a verdict moves on to the next file still to review.

const meta = { title: 'Record page/Focus page from blocks/Verdict edited in place', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const gos = resource('gos')
  .table('gos')
  .fields({ id: f.integer().readOnly().filterable().sortable(), item: f.text() })
  .primaryKey((r) => r.id)

const goFiles = resource('go_files')
  .table('go_files')
  .fields({ id: f.integer().readOnly().filterable().sortable(), go_id: f.relation('gos').filterable(), file: f.file(), verdict: f.enum(['approved', 'changes_requested']).optional(), verdict_note: f.text().optional() })
  .primaryKey((r) => r.id)

const review = FocusPage({
  label: '{{item}}',
  children: RelatedList({
    reference: 'go_files',
    target: 'go_id',
    sort: ['id asc'],
    children: ShownFile({ source: 'file', detail: 'verdict', next: 'isNull(verdict)', children: FocusSlot({ zone: 'primary', children: EditField({ source: 'verdict', control: 'segmented' }) }) }),
  }),
})

const gosView = view<typeof gos>('gos').names({ singular: 'Go', plural: 'Gos' }).title((r) => r.item).record({ focus: true, tree: review })
const filesView = view<typeof goFiles>('go_files').fields((r) => ({
  verdict: r.verdict.valueLabels({ approved: 'Approved', changes_requested: 'Changes requested' }).onChange([{ label: 'Request changes', when: "verdict = 'changes_requested'", fields: ['verdict_note'] }]),
  verdict_note: r.verdict_note.label('What should change?'),
}))

const models = { gos: gos.toModel(), go_files: goFiles.toModel() }
const withPlan = (model: ViewModel): ViewModel => {
  const page = model.record
  if (!page || !('tree' in page)) return model
  return { ...model, record: { ...page, reads: compileReadPlan(page.tree as LayoutNode, { models, root: 'gos' }).plan } }
}

const markdown = (text: string) => `data:text/markdown;base64,${btoa(text)}`
const storedFile = (id: number, name: string, text: string) => ({ uri: `private:1/${id}?name=${name}`, name, type: 'text/markdown', size: text.length, url: markdown(text) })

/** The rows the fake server holds. */
let stored: Record<string, Array<Record<string, unknown>>> = {}

const GoPage = () => {
  const [api] = useState(() => {
    const created = fakeApi({
      resources: Object.values(models),
      views: [withPlan(gosView.toModel()), filesView.toModel()],
      rows: { gos: [{ id: 1, item: 'Ship the billing page' }], go_files: [{ id: 1, go_id: 1, file: storedFile(1, 'plan.md', '# The plan'), verdict: null, verdict_note: null }, { id: 2, go_id: 1, file: storedFile(2, 'notes.md', '# Notes'), verdict: null, verdict_note: null }] },
    })
    stored = created.rows
    return created
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/gos/1" workspace="Releases" />
    </div>
  )
}

const file = (id: number) => stored.go_files!.find((row) => row.id === id)!

export const Checks: StoryObj = {
  name: "A file's verdict edited in place asks for its note, saves both and moves on (checks)",
  render: () => <GoPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click((await canvas.findAllByRole('button', { name: 'Changes requested' }))[0]!)
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Request changes' }))
    await userEvent.type(dialog.getByRole('textbox'), 'Name the steps')
    await userEvent.click(dialog.getByRole('button', { name: 'Request changes' }))
    await waitFor(() => expect([file(1).verdict, file(1).verdict_note]).toEqual(['changes_requested', 'Name the steps']))
    // The verdict on a file still to review moves on to the next
    await waitFor(() => expect(canvasElement.querySelector('iframe[title="notes.md"]')).not.toBeNull(), { timeout: 4000 })
    await userEvent.click((await canvas.findAllByRole('button', { name: 'Approved' }))[0]!)
    await waitFor(() => expect(file(2).verdict).toBe('approved'))
  },
}

// The same review where the go keeps count of its files still undecided and is decided by the last verdict, as the
// server's write does: the last approval asks first, reading the go as `@root`, and the decided go shows at once.
const decidingGos = resource('gos')
  .table('gos')
  .fields({ id: f.integer().readOnly().filterable().sortable(), item: f.text(), undecided: f.integer(), status: f.enum(['waiting', 'decided']) })
  .primaryKey((r) => r.id)

const deciding = FocusPage({
  label: '{{item}}',
  children: [
    Show({ when: "@root.status = 'decided'", children: Text({ children: 'The go is decided.' }) }),
    RelatedList({
      reference: 'go_files',
      target: 'go_id',
      sort: ['id asc'],
      children: ShownFile({ source: 'file', detail: 'verdict', next: 'isNull(verdict)', children: FocusSlot({ zone: 'primary', children: EditField({ source: 'verdict', control: 'segmented' }) }) }),
    }),
  ],
})

const decidingView = view<typeof decidingGos>('gos').names({ singular: 'Go', plural: 'Gos' }).title((r) => r.item).record({ focus: true, tree: deciding })
const decidingFiles = view<typeof goFiles>('go_files').fields((r) => ({
  verdict: r.verdict.valueLabels({ approved: 'Approved', changes_requested: 'Changes requested' }).onChange([{ label: 'Approve the last file', root: 'gos', when: "verdict = 'approved' AND @root.undecided = 1", confirm: 'Approving the last file starts the go.' }]),
}))

// Once the fake server took a write, its reads take `slowReads` milliseconds, as on a slow connection
const DecidingPage = ({ slowReads = 0 }: { slowReads?: number }) => {
  const [api] = useState(() => {
    const all = { gos: decidingGos.toModel(), go_files: goFiles.toModel() }
    const planned = decidingView.toModel()
    const page = planned.record as { tree: LayoutNode }
    const created = fakeApi({
      resources: Object.values(all),
      views: [{ ...planned, record: { ...planned.record!, reads: compileReadPlan(page.tree, { models: all, root: 'gos' }).plan } } as ViewModel, decidingFiles.toModel()],
      rows: { gos: [{ id: 1, item: 'Ship the billing page', undecided: 2, status: 'waiting' }], go_files: [{ id: 1, go_id: 1, file: storedFile(1, 'plan.md', '# The plan'), verdict: null, verdict_note: null }, { id: 2, go_id: 1, file: storedFile(2, 'notes.md', '# Notes'), verdict: null, verdict_note: null }] },
      // The write that sets a verdict counts the go's files left, and the last one decides it
      afterWrite: (name, _row, rows) => {
        if (name !== 'go_files') return
        const go = rows.gos![0]!
        go.undecided = rows.go_files!.filter((entry) => entry.verdict === null || entry.verdict === undefined).length
        go.status = go.undecided === 0 ? 'decided' : 'waiting'
      },
    })
    stored = created.rows
    let wrote = false
    const wait = () => new Promise((resolve) => setTimeout(resolve, wrote ? slowReads : 0))
    const list: typeof created.client.list = async (...args) => wait().then(() => created.client.list(...args))
    const get: typeof created.client.get = async (...args) => wait().then(() => created.client.get(...args))
    const update: typeof created.client.update = (...args) => {
      wrote = true
      return created.client.update(...args)
    }
    return { ...created, client: { ...created.client, list, get, update } }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/gos/1" workspace="Releases" />
    </div>
  )
}

export const Deciding: StoryObj = {
  name: 'The next file starts unchosen, the last approval asks first, and the decided go shows at once (checks)',
  render: () => <DecidingPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click((await canvas.findAllByRole('button', { name: 'Approved' }))[0]!)
    await waitFor(() => expect(file(1).verdict).toBe('approved'))
    await waitFor(() => expect(canvasElement.querySelector('iframe[title="notes.md"]')).not.toBeNull(), { timeout: 4000 })
    // The next file holds its own verdict, none yet, not the one saved on the file before
    await waitFor(async () => expect((await canvas.findAllByRole('button', { name: 'Approved' }))[0]).toHaveAttribute('aria-pressed', 'false'))
    await userEvent.click(canvas.getAllByRole('button', { name: 'Approved' })[0]!)
    const asked = within(await within(document.body).findByRole('dialog', { name: 'Approve the last file' }))
    expect(asked.getByText('Approving the last file starts the go.')).toBeVisible()
    await userEvent.click(asked.getByRole('button', { name: 'Approve the last file' }))
    await waitFor(() => expect(file(2).verdict).toBe('approved'))
    expect(await canvas.findByText('The go is decided.')).toBeVisible()
  },
}

export const Hurried: StoryObj = {
  name: 'A second press while the go is slowly read again writes nothing, and the last approval still asks first (checks)',
  render: () => <DecidingPage slowReads={800} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const approved = async () => (await canvas.findAllByRole('button', { name: 'Approved' }))[0]!
    await userEvent.click(await approved())
    await waitFor(() => expect(file(1).verdict).toBe('approved'))
    // The go still says two files are undecided: the verdict waits for it to be read again, and so does moving on
    await userEvent.click(await approved())
    await waitFor(() => expect(canvasElement.querySelector('iframe[title="notes.md"]')).not.toBeNull(), { timeout: 4000 })
    expect(file(2).verdict).toBeNull()
    await waitFor(async () => expect((await approved()).closest('[aria-busy="true"]')).toBeNull())
    await userEvent.click(await approved())
    const asked = within(await within(document.body).findByRole('dialog', { name: 'Approve the last file' }))
    await userEvent.click(asked.getByRole('button', { name: 'Approve the last file' }))
    await waitFor(() => expect(file(2).verdict).toBe('approved'))
  },
}

// The go's own item, a line of text edited in place: what is typed saves once, as the focus leaves it
const itemTree = FocusPage({ label: '{{item}}', children: FocusSlot({ zone: 'primary', children: EditField({ source: 'item', label: 'Item' }) }) })
const itemView = view<typeof gos>('gos').names({ singular: 'Go', plural: 'Gos' }).title((r) => r.item).record({ focus: true, tree: itemTree })

/** The writes of the go's item the fake server took. */
let itemWrites = 0

const ItemPage = () => {
  const [api] = useState(() => {
    const created = fakeApi({ resources: Object.values(models), views: [withPlan(itemView.toModel())], rows: { gos: [{ id: 1, item: 'Ship the billing page' }] } })
    stored = created.rows
    itemWrites = 0
    const update: typeof created.client.update = (...args) => {
      itemWrites += 1
      return created.client.update(...args)
    }
    return { ...created, client: { ...created.client, update } }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/gos/1" workspace="Releases" />
    </div>
  )
}

export const TextChecks: StoryObj = {
  name: 'A line of text edited in place saves once, as the focus leaves it, not on each key (checks)',
  render: () => <ItemPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const box = await canvas.findByRole('textbox', { name: 'Item' })
    await userEvent.clear(box)
    await userEvent.type(box, 'Ship it')
    expect(itemWrites).toBe(0)
    await userEvent.tab()
    await waitFor(() => expect(stored.gos!.find((row) => row.id === 1)!.item).toBe('Ship it'))
    expect(itemWrites).toBe(1)
  },
}

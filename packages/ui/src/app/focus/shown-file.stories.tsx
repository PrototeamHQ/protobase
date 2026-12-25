import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, FocusNotice, FocusPage, FocusSlot, RelatedList, Show, ShownFile, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { f, resource, view, type ViewModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Focus page from blocks/Files one at a time', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A go waiting on its files, reviewed one file at a time on its focus page: the file shown fills the surface in its
// viewer, the bar picks the file and gives it a verdict, a first verdict moves on to the next file to review, the
// approval that starts the go asks first, and a change request's note keeps its draft until it is saved

const gos = resource('gos')
  .table('gos')
  .fields({ id: f.integer().readOnly().filterable().sortable(), item: f.text() })
  .primaryKey((r) => r.id)

const goFiles = resource('go_files')
  .table('go_files')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    go_id: f.relation('gos').filterable(),
    file: f.file(),
    verdict: f.enum(['approved', 'changes_requested']).optional(),
    verdict_note: f.text().optional(),
    // Whether approving this file starts the go: the only file left to review, every other approved (a reader field on a real app)
    starts_go: f.boolean(),
  })
  .primaryKey((r) => r.id)

const review = FocusPage({
  label: '{{item}}',
  children: RelatedList({
    reference: 'go_files',
    target: 'go_id',
    sort: ['id asc'],
    children: ShownFile({
      source: 'file',
      detail: 'verdict',
      next: 'isNull(verdict)',
      children: [
        FocusSlot({ zone: 'primary', children: [Action({ name: 'request_changes' }), Action({ name: 'approve_file', variant: 'primary', title: 'Approve and start this?' })] }),
        Show({ when: "verdict = 'changes_requested'", children: FocusNotice({ level: 'info', actions: Action({ name: 'request_changes', label: 'Edit note', variant: 'ghost' }), children: 'Your note: {{verdict_note}}' }) }),
      ],
    }),
  }),
})

const gosView = view<typeof gos>('gos').names({ singular: 'Go', plural: 'Gos' }).title((r) => r.item).record({ focus: true, tree: review })

const filesView = view<typeof goFiles>('go_files')
  .fields((r) => ({ verdict: r.verdict.valueLabels({ approved: 'Approved', changes_requested: 'Changes requested' }) }))
  .actions((a) => [
    a.update('approve_file', { label: 'Approve', confirm: 'Every file is approved, so this closes the approval and what it asks goes ahead.', confirmWhen: 'starts_go', set: { verdict: 'approved', verdict_note: null } }),
    a.update('request_changes', {
      label: 'Request changes',
      inputs: (i) => [i.text('note', { label: 'What should change?', help: 'The worker gets this note once every file has a verdict.', multiline: true, from: 'verdict_note', draft: true })],
      set: { verdict: 'changes_requested', verdict_note: '{{note}}' },
    }),
  ])

const models = { gos: gos.toModel(), go_files: goFiles.toModel() }

// The server plans the focus tree for its caller; the fake one serves the views as given, so the story plans it as the server would
const withPlan = (model: ViewModel): ViewModel => {
  const page = model.record
  if (!page || !('tree' in page)) return model
  return { ...model, record: { ...page, reads: compileReadPlan(page.tree as LayoutNode, { models, root: 'gos' }).plan } }
}

const markdown = (text: string) => `data:text/markdown;base64,${btoa(text)}`
const stored = (id: number, name: string, text: string) => ({ uri: `private:1/${id}?name=${name}`, name, type: 'text/markdown', size: text.length, url: markdown(text) })

const rows = (firstName: string) => ({
  gos: [{ id: 1, item: 'Ship the billing page' }],
  go_files: [
    { id: 1, go_id: 1, file: stored(1, firstName, '# The plan\n\nShip it.'), verdict: null, verdict_note: null, starts_go: false },
    { id: 2, go_id: 1, file: stored(2, 'notes.md', '# Notes\n\nTwo steps.'), verdict: null, verdict_note: null, starts_go: true },
  ],
})

const GoPage = ({ firstName = 'plan.md' }: { firstName?: string }) => {
  const [api] = useState(() => fakeApi({ resources: Object.values(models), views: [withPlan(gosView.toModel()), filesView.toModel()], rows: rows(firstName) }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/gos/1" workspace="Releases" />
    </div>
  )
}

export const FilesOneAtATime: StoryObj = { name: 'A go reviewed file by file', render: () => <GoPage /> }

const frameOf = async (canvasElement: HTMLElement, name: string) =>
  waitFor(() => {
    const frame = canvasElement.querySelector<HTMLIFrameElement>(`iframe[title="${name}"]`)
    if (!frame) throw new Error(`No frame shows ${name}`)
    return frame
  })

const longName = 'releaseplanforrecordpageswithfileattachmentsandreviewdecisions.md'

export const LongFileName: StoryObj = {
  tags: ['play', 'touch'],
  parameters: { viewport: { options: { mobile: { name: 'Mobile 390', styles: { width: '390px', height: '844px' }, type: 'mobile' } } } },
  globals: { viewport: { value: 'mobile' } },
  render: () => <GoPage firstName={longName} />,
  play: async ({ canvasElement }) => {
    await frameOf(canvasElement, longName)
    const canvas = within(canvasElement)
    const picker = canvas.getByRole('button', { name: `1 of 2 · ${longName}` })
    const next = canvas.getByRole('link', { name: 'Next file' })
    const label = canvas.getByText(`1 of 2 · ${longName}`)
    await expect(picker).toHaveAttribute('title', longName)
    await expect(next.getBoundingClientRect().right).toBeLessThanOrEqual(390)
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    await expect(getComputedStyle(label).textOverflow).toBe('ellipsis')
  },
}

export const FilesOneAtATimeChecks: StoryObj = {
  ...FilesOneAtATime,
  name: 'A go reviewed file by file: links to each, moving on, asking before it starts, and a kept note (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    // It opens on the first file to review, in its viewer, with a real link to the next
    await frameOf(canvasElement, 'plan.md')
    expect(await canvas.findByRole('button', { name: /1 of 2 · plan\.md/ })).toBeInTheDocument()
    expect(canvas.getByRole('link', { name: 'Next file' }).getAttribute('href')).toMatch(/\/gos\/1\?item=2$/)
    // A first verdict moves on to the next file to review, and says so
    await userEvent.click(canvas.getByRole('button', { name: 'Approve' }))
    expect(await canvas.findByText('Approve: plan.md. Showing notes.md, 2 of 2.')).toBeInTheDocument()
    await frameOf(canvasElement, 'notes.md')
    // The menu names each file with its verdict, each a link
    await userEvent.click(canvas.getByRole('button', { name: /2 of 2 · notes\.md/ }))
    const menu = within(await body.findByRole('menu'))
    expect(menu.getByRole('menuitem', { name: '1 · plan.md · Approved' }).getAttribute('href')).toMatch(/item=1$/)
    await userEvent.keyboard('{Escape}')
    // Approving the last file starts the go, so it asks first
    await userEvent.click(canvas.getByRole('button', { name: 'Approve' }))
    const ask = within(await body.findByRole('dialog', { name: 'Approve and start this?' }))
    await userEvent.click(ask.getByRole('button', { name: 'Cancel' }))
    // A change request's note keeps its draft while its dialog is closed and opened again
    await userEvent.click(canvas.getByRole('button', { name: 'Request changes' }))
    let note = within(await body.findByRole('dialog', { name: 'Request changes' }))
    await userEvent.type(note.getByRole('textbox', { name: 'What should change?' }), 'Split the second step.')
    await userEvent.click(note.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull())
    await userEvent.click(canvas.getByRole('button', { name: 'Request changes' }))
    note = within(await body.findByRole('dialog', { name: 'Request changes' }))
    expect(note.getByRole('textbox', { name: 'What should change?' })).toHaveValue('Split the second step.')
    await userEvent.click(note.getByRole('button', { name: 'Request changes' }))
    // No other file is left to review, so it stays, with the note
    expect(await canvas.findByText('Your note: Split the second step.')).toBeInTheDocument()
    expect(canvas.getByRole('button', { name: /2 of 2 · notes\.md/ })).toBeInTheDocument()
    // Edit note opens it from the note saved
    await userEvent.click(canvas.getByRole('button', { name: 'Edit note' }))
    note = within(await body.findByRole('dialog', { name: 'Edit note' }))
    expect(note.getByRole('textbox', { name: 'What should change?' })).toHaveValue('Split the second step.')
  },
}

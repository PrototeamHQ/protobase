import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { EditField, FocusPage, FocusSlot, RelatedList, ShownFile, compileReadPlan, type LayoutNode } from '@protobase/layout'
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

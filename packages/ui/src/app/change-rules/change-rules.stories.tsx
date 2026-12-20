import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions, type ResourcePermissions } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A review's verdict with change rules: "Changes requested" asks for a note and saves both together, then tells the
// author; "Approved" saves at once; Cancel keeps the verdict it had.

const meta = { title: 'Fields/Change rules', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const files = resource('files')
  .table('files')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), verdict: f.enum(['pending', 'approved', 'changes_requested']), review_note: f.text().optional() })
  .primaryKey((r) => r.id)

const filesView = view<typeof files>('files')
  .title((r) => r.name)
  .names({ singular: 'File', plural: 'Files' })
  .fields((r) => ({
    verdict: r.verdict.valueLabels({ pending: 'Pending', approved: 'Approved', changes_requested: 'Changes requested' }).onChange([
      { label: 'Request changes', when: "verdict = 'changes_requested'", confirm: 'Say what to change.', fields: ['review_note'], then: [{ call: 'notify-author', body: { file: '{{id}}', note: '{{review_note}}' } }] },
    ]),
    review_note: r.review_note.label('Note'),
  }))
  .list((r) => ({ columns: [r.name, r.verdict], sort: [[r.id, 'asc']], editable: [r.verdict] }))

/** The rows the fake server holds, and what each call posted. */
let stored: Record<string, Array<Record<string, unknown>>> = {}
const posts: Record<string, unknown> = {}

const Files = ({ at }: { at: string }) => {
  const [client] = useState(() => {
    const permissions: Record<string, ResourcePermissions> = { files: { read: true, create: true, update: true, delete: false, conditional: [] } }
    const api = fakeApi({ resources: [files.toModel()], views: [filesView.toModel()], rows: { files: [{ id: 1, name: 'plan.pdf', verdict: 'pending', review_note: null }, { id: 2, name: 'shot.png', verdict: 'pending', review_note: null }] }, permissions })
    stored = api.rows
    const invoke = async (name: string, options?: InvokeOptions) => {
      posts[name] = options?.body
      return { ok: true }
    }
    return { ...api.client, invoke } as typeof api.client
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl={at} />
    </div>
  )
}

const file = (id: number) => stored.files!.find((row) => row.id === id)!

const verdictCell = async (canvasElement: HTMLElement, name: string) => {
  const row = (await within(canvasElement).findByText(name)).closest<HTMLElement>('[role=row]')!
  return within(row).getAllByRole('gridcell')[1]!
}

export const InTheList: StoryObj = {
  name: 'A change rule asks for a note in a list cell, saves both, then calls (checks)',
  tags: ['play', '!dev'],
  render: () => <Files at="/files" />,
  play: async ({ canvasElement }) => {
    await userEvent.dblClick(await verdictCell(canvasElement, 'plan.pdf'))
    await userEvent.selectOptions(within(await verdictCell(canvasElement, 'plan.pdf')).getByRole('combobox'), 'Changes requested')
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Request changes' }))
    expect(dialog.getByText('Say what to change.')).toBeVisible()
    await userEvent.type(dialog.getByRole('textbox'), 'Crop the margins')
    await userEvent.click(dialog.getByRole('button', { name: 'Request changes' }))
    await waitFor(() => expect([file(1).verdict, file(1).review_note]).toEqual(['changes_requested', 'Crop the margins']))
    await waitFor(() => expect(posts['notify-author']).toEqual({ file: 1, note: 'Crop the margins' }))
  },
}

export const CancelKeeps: StoryObj = {
  name: 'Cancel keeps the verdict the field had (checks)',
  tags: ['play', '!dev'],
  render: () => <Files at="/files" />,
  play: async ({ canvasElement }) => {
    await userEvent.dblClick(await verdictCell(canvasElement, 'shot.png'))
    await userEvent.selectOptions(within(await verdictCell(canvasElement, 'shot.png')).getByRole('combobox'), 'Changes requested')
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Request changes' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Request changes' })).toBeNull())
    expect(file(2).verdict).toBe('pending')
    // A change no rule holds for saves as it is
    await userEvent.dblClick(await verdictCell(canvasElement, 'shot.png'))
    await userEvent.selectOptions(within(await verdictCell(canvasElement, 'shot.png')).getByRole('combobox'), 'Approved')
    await waitFor(() => expect(file(2).verdict).toBe('approved'))
  },
}

export const InTheForm: StoryObj = {
  name: "In the record's form the rule's dialog sets the note beside the verdict, which Save sends (checks)",
  tags: ['play', '!dev'],
  render: () => <Files at="/files/1" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.selectOptions(await canvas.findByRole('combobox', { name: 'Verdict' }), 'Changes requested')
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Request changes' }))
    await userEvent.type(dialog.getByRole('textbox'), 'Name the file plainly')
    await userEvent.click(dialog.getByRole('button', { name: 'Request changes' }))
    expect(await canvas.findByDisplayValue('Name the file plainly')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect([file(1).verdict, file(1).review_note]).toEqual(['changes_requested', 'Name the file plainly']))
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { App } from './app'
import { fakeInvoiceClient } from './testing/fake-invoice-client'

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

const meta = {
  title: 'Record/Editing lines',
  parameters: { layout: 'fullscreen' },
  // Unsaved changes are kept in local storage; start every story without any.
  beforeEach: () => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('protobase:draft:')) localStorage.removeItem(key)
  },
} satisfies Meta
export default meta

const render = (fake: ReturnType<typeof fakeInvoiceClient>) => () => (
  <div className="h-screen">
    <App client={fake.client} auth={session} initialUrl="/invoices/i1" />
  </div>
)

const lineRows = (canvasElement: HTMLElement) => canvasElement.querySelectorAll('[data-line-id]')

const retype = async (input: HTMLElement, typed: string) => {
  await userEvent.clear(input)
  await userEvent.type(input, typed)
}

const edited = fakeInvoiceClient()
/** A line's field changed, a line added and one removed, all written with the record by one Save. */
export const EditAddRemoveThenSave: StoryObj = {
  tags: ['play'],
  render: render(edited),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await retype(await canvas.findByRole('textbox', { name: 'Quantity, line 1' }), '5')

    await userEvent.click(canvas.getByRole('button', { name: 'Actions for Line C' }))
    await userEvent.click(canvas.getByRole('menuitem', { name: 'Remove line' }))
    await waitFor(() => expect(lineRows(canvasElement)).toHaveLength(2))

    await userEvent.click(canvas.getByRole('button', { name: 'Add line' }))
    await waitFor(() => expect(lineRows(canvasElement)).toHaveLength(3))
    await retype(canvas.getByRole('textbox', { name: 'Description, line 3' }), 'Line D')
    await retype(canvas.getByRole('textbox', { name: 'Quantity, line 3' }), '2')

    expect((await canvas.findAllByText('Unsaved changes')).length).toBeGreaterThan(0)
    expect(edited.batches).toHaveLength(0)
    await userEvent.click(canvas.getAllByRole('button', { name: 'Save' })[0]!)
    await waitFor(() => expect(edited.batches).toHaveLength(1))
    expect(edited.batches[0]).toEqual([
      { op: 'delete', resource: 'invoice_lines', key: 'l3', etag: '"l3-v1"' },
      { op: 'update', resource: 'invoice_lines', key: 'l1', data: { quantity: 5 }, etag: '"l1-v1"' },
      { op: 'create', resource: 'invoice_lines', data: { description: 'Line D', quantity: 2, invoice_id: 'i1', position: 3 } },
    ])
  },
}

const refused = fakeInvoiceClient({
  failBatch: () =>
    new ApiError({
      type: 'urn:protobase:problem:invalid-record',
      title: 'Bad Request',
      status: 400,
      detail: 'The record is invalid.',
      operation: 0,
      errors: [{ field: 'quantity', code: 'invalid-value', message: 'must be at least 1', params: { min: 1 } }],
    }),
})
/** The server turned down a line: the field shows why on that line, and the changes stay to put right. */
export const RefusalShowsOnTheLine: StoryObj = {
  tags: ['play'],
  render: render(refused),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const quantity = await canvas.findByRole('textbox', { name: 'Quantity, line 2' })
    await retype(quantity, '0')
    await userEvent.click(canvas.getAllByRole('button', { name: 'Save' })[0]!)
    expect(await canvas.findByText('Could not save')).toBeInTheDocument()
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Quantity, line 2' })).toHaveAttribute('aria-invalid', 'true'))
    expect(canvas.getByRole('textbox', { name: 'Quantity, line 1' })).not.toHaveAttribute('aria-invalid')
    expect(canvas.getByRole('textbox', { name: 'Quantity, line 2' })).toHaveValue('0')
  },
}

const detailed = fakeInvoiceClient({ details: true })
/** Fields a line has no column for open behind its Details, with how many are filled in, and are saved with the rest. */
export const MoreFieldsBehindDetails: StoryObj = {
  tags: ['play'],
  render: render(detailed),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const details = await canvas.findByRole('button', { name: 'Details of Line B' })
    expect(details).toHaveTextContent('Details')
    expect(canvas.getByRole('button', { name: 'Details of Line A, 1 filled in' })).toHaveTextContent('Details1')
    // A column of the list that is behind Details is no column here
    expect(canvas.getByText('Quantity')).toBeVisible()
    expect(canvas.queryByText('Note')).toBeNull()
    await userEvent.click(details)
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Details of Line B' }))
    expect(dialog.getByText('Printed under the line.')).toBeVisible()
    await userEvent.type(dialog.getByRole('textbox', { name: 'Note' }), 'Second visit')
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Details of Line B, 1 filled in' })).toHaveTextContent('Details1'))
    await userEvent.click(canvas.getAllByRole('button', { name: 'Save' })[0]!)
    await waitFor(() => expect(detailed.batches).toEqual([[{ op: 'update', resource: 'invoice_lines', key: 'l2', data: { note: 'Second visit' }, etag: '"l2-v1"' }]]))
  },
}

const refusedDetail = fakeInvoiceClient({
  details: true,
  failBatch: () => new ApiError({ type: 'urn:protobase:problem:invalid-record', title: 'Bad Request', status: 400, detail: 'The record is invalid.', operation: 0, errors: [{ field: 'note', code: 'invalid-value', message: 'Keep it under 20 characters' }] }),
})
/** A refusal of a field behind Details says why under its line, and at the field. */
export const RefusalBehindDetails: StoryObj = {
  tags: ['play'],
  render: render(refusedDetail),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await retype(await canvas.findByRole('textbox', { name: 'Quantity, line 2' }), '4')
    await userEvent.click(canvas.getAllByRole('button', { name: 'Save' })[0]!)
    await waitFor(() => expect(lineRows(canvasElement)[1]).toHaveAttribute('aria-invalid', 'true'))
    await userEvent.click(canvas.getByRole('button', { name: 'Details of Line B' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Details of Line B' }))
    expect(dialog.getByRole('textbox', { name: 'Note' })).toHaveAttribute('aria-invalid', 'true')
  },
}

const issued = fakeInvoiceClient({ locked: true })
/** A record that cannot change, such as an issued invoice, shows its lines without inputs, handles or Add line. */
export const LockedWhenTheRecordCannotChange: StoryObj = {
  tags: ['play'],
  render: render(issued),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(lineRows(canvasElement)).toHaveLength(3))
    expect(canvas.queryByRole('button', { name: 'Add line' })).toBeNull()
    expect(canvas.queryAllByRole('button', { name: /Drag to reorder/ })).toHaveLength(0)
    expect(canvas.queryByRole('textbox', { name: 'Quantity, line 1' })).toBeNull()
    expect(canvas.getByText('Line A')).toBeInTheDocument()
  },
}

const issuedDetailed = fakeInvoiceClient({ locked: true, details: true })
/** What is behind Details is still read on a record that cannot change, and not edited. */
export const LockedDetails: StoryObj = {
  tags: ['play'],
  render: render(issuedDetailed),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Details of Line A, 1 filled in' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Details of Line A' }))
    expect(dialog.getByText('Note')).toBeVisible()
    expect(dialog.getByText('Measured on site')).toBeVisible()
    expect(dialog.queryByRole('textbox')).toBeNull()
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
    expect(issuedDetailed.batches).toEqual([])
  },
}

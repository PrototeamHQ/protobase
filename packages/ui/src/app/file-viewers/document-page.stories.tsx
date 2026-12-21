import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ApiError, createStaticSession, type ResourcePermissions } from '@protobase/client'
import { f, resource, view, type ViewModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Documents', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const invoices = resource('invoices')
  .table('invoices')
  .fields({ id: f.integer().readOnly().filterable(), number: f.text() })
  .primaryKey((r) => r.id)

// The view as `/meta` sends it: the server makes an `a.open` a link to the record's address with `?document=`
const invoicesView: ViewModel = view<typeof invoices>('invoices')
  .title((r) => r.number)
  .names({ singular: 'Invoice', plural: 'Invoices' })
  .actions((a) => [a.link('pdf', { label: 'Invoice PDF', icon: 'file-text', to: { kind: 'record', resource: 'invoices', key: '{{id}}', document: 'pdf' } })])
  .toModel()

const permissions: Record<string, ResourcePermissions> = { invoices: { read: true, create: false, update: false, delete: false, conditional: [] } }


const Invoice = ({ path, document }: { path: string; document: (resource: string, key: string, name: string) => Promise<Blob> }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [invoices.toModel()],
      views: [invoicesView],
      rows: { invoices: [{ id: 7, number: 'INV-7' }] },
      permissions,
      // A type the app has no viewer of, so its page offers the file to download
      documents: { invoices: [{ name: 'pdf', type: 'application/x-invoice', extension: 'inv', filename: '{{number}}.inv' }] },
      document,
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={path} />
    </div>
  )
}

/** The action opens the record's document on a page of its own; the file is read by the app's client, with its token, and downloads where no viewer shows its type. */
export const OpensInItsViewer: StoryObj = {
  tags: ['play'],
  render: () => <Invoice path="/invoices/7" document={async (resource, key, name) => new Blob([`${resource} ${key} ${name}`], { type: 'application/x-invoice' })} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('link', { name: 'Invoice PDF' }))
    const download = (await canvas.findAllByRole('link', { name: 'Download' }))[0]!
    expect(download).toHaveAttribute('download', 'INV-7.inv')
    expect(download.getAttribute('href')).toMatch(/^blob:/)
    await userEvent.click(canvas.getByRole('link', { name: 'Back to the record' }))
    expect(await canvas.findByRole('link', { name: 'Invoice PDF' })).toBeVisible()
  },
}

/** A document the server refuses to draw says why. */
export const RefusedDocument: StoryObj = {
  tags: ['play'],
  render: () => (
    <Invoice
      path="/invoices/7?document=pdf"
      document={async () => {
        throw new ApiError({ type: 'urn:protobase:problem:unprintable-text', title: 'Unprocessable Content', status: 422, detail: 'The font has no "☃"' })
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('The font has no "☃"')).toBeVisible()
  },
}

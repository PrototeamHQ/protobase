import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { ApiError, createStaticSession, type ResourcePermissions } from '@protobase/client'
import { f, resource, view, type ViewModel } from '@protobase/schema'
import { App } from '../app'
import { defineUi } from '../pages/project-ui'
import { fakeApi } from '../testing/fake-api'
import type { FileViewerProps } from './file-viewer'
import { useFileText } from './use-file-text'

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

const TextViewer = ({ file }: FileViewerProps) => <p className="p-6">{useFileText(file).data ?? 'Reading…'}</p>
const ui = defineUi({ fileViewers: { 'application/pdf': { component: TextViewer } } })

const Invoice = ({ path, document }: { path: string; document: (resource: string, key: string, name: string) => Promise<Blob> }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [invoices.toModel()],
      views: [invoicesView],
      rows: { invoices: [{ id: 7, number: 'INV-7' }] },
      permissions,
      documents: { invoices: [{ name: 'pdf', type: 'application/pdf', extension: 'pdf', filename: '{{number}}.pdf' }] },
      document,
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={path} ui={ui} />
    </div>
  )
}

/** The action opens the record's document in the viewer for its type; the file is read by the app's client, with its token. */
export const OpensInItsViewer: StoryObj = {
  tags: ['play'],
  render: () => <Invoice path="/invoices/7" document={async (resource, key, name) => new Blob([`${resource} ${key} ${name}`], { type: 'application/pdf' })} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('link', { name: 'Invoice PDF' }))
    expect(await canvas.findByText('invoices 7 pdf')).toBeVisible()
    const download = canvas.getByRole('link', { name: 'Download' })
    expect(download).toHaveAttribute('download', 'INV-7.pdf')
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

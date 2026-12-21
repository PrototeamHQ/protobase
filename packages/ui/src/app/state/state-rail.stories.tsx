import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Dialog, Input, Show, Text, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

const meta = { title: "Record page/Blocks reading the rail's state", parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })
const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))

// Rename, from the record page's rail: its lines follow the form's own state and the rail's run of the action
const renameTree = dialog(
  'rename_invoice',
  Dialog({
    title: 'Rename invoice',
    children: [
      Input({ name: 'reference', label: 'Reference', required: true }),
      Show({ when: '@form.filled = false', children: Text({ children: 'A reference is needed to rename it.' }) }),
      Show({ when: '@form.dirty = false', children: Text({ children: 'Nothing changed yet.' }) }),
      Show({ when: '@form.sending = true', children: Text({ children: 'Renaming…' }) }),
      // The rail's run of the action, which the record page holds around the dialog it opens
      Show({ when: '@action.rename.running = true', children: Text({ children: 'Saving the new reference.' }) }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'rename_invoice', resource: 'invoices', tree: renameTree, reads: compileReadPlan(renameTree, { models, root: 'invoices' }).plan }]
const rename: ActionModel = { name: 'rename', label: 'Rename', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'rename_invoice' }, { call: 'rename-invoice', body: { id: '{{id}}', reference: '{{@form.reference}}' } }] } }
const views = salesViews.map((view) => (view.resource === 'invoices' ? { ...view, actions: [...view.actions, rename] } : view))

let release: () => void = () => {}

const Invoices = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views, rows: salesRows, dialogs }).client
    const invoke = () => new Promise((done) => (release = () => done({ ok: true })))
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices/7" workspace="Veldhuis Supply" />
    </div>
  )
}

export const RailState: StoryObj = {
  name: "A dialog the rail opens reads its form's state and the rail's run (checks)",
  render: () => <Invoices />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Rename' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Rename invoice' }))
    expect(body.getByText('A reference is needed to rename it.')).toBeVisible()
    expect(body.getByText('Nothing changed yet.')).toBeVisible()
    const reference = body.getByRole('textbox', { name: /Reference/ })
    // Typed and cleared again, it is as it started
    await userEvent.type(reference, 'x')
    await waitFor(() => expect(body.queryByText('Nothing changed yet.')).toBeNull())
    await userEvent.clear(reference)
    expect(await body.findByText('Nothing changed yet.')).toBeVisible()
    await userEvent.type(reference, 'INV-1107-B')
    await waitFor(() => expect(body.queryByText('A reference is needed to rename it.')).toBeNull())
    expect(body.queryByText('Saving the new reference.')).toBeNull()
    await userEvent.click(body.getByRole('button', { name: 'Rename' }))
    expect(await body.findByText('Renaming…')).toBeVisible()
    expect(await body.findByText('Saving the new reference.')).toBeVisible()
    release()
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Rename invoice' })).toBeNull())
  },
}

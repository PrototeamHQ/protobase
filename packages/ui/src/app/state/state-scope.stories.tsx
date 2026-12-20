import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Dialog, Input, Show, Text, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

const meta = { title: 'Record page/Blocks reading state', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })
const models = Object.fromEntries(salesResources.map((model) => [model.name, model]))

// Rename: its lines follow the form's own state, what it holds and how its send goes, with no prop of their own
const renameTree = dialog(
  'rename_invoice',
  Dialog({
    title: 'Rename invoice',
    children: [
      Input({ name: 'reference', label: 'Reference', required: true }),
      Show({ when: '@form.filled = false', children: Text({ children: 'A reference is needed to rename it.' }) }),
      Show({ when: '@form.sending = true', children: Text({ children: 'Renaming…' }) }),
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

export const FormState: StoryObj = {
  name: "A dialog's lines follow its form's state (checks)",
  render: () => <Invoices />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Rename' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Rename invoice' }))
    expect(body.getByText('A reference is needed to rename it.')).toBeVisible()
    await userEvent.type(body.getByRole('textbox', { name: /Reference/ }), 'INV-1107-B')
    await waitFor(() => expect(body.queryByText('A reference is needed to rename it.')).toBeNull())
    await userEvent.click(body.getByRole('button', { name: 'Rename' }))
    expect(await body.findByText('Renaming…')).toBeVisible()
    release()
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Rename invoice' })).toBeNull())
  },
}

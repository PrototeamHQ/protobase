import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Action, Dialog, Menu, Text, compileReadPlan, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// The steps to connect an editor, which only show something: their one button reads Done

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })
const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })
const tree = Dialog({ title: 'Connect your editor', close: 'Done', children: Text({ children: 'Open the editor, then paste the address.' }) })
const steps: DialogModel = { name: 'editor_steps', tree, reads: compileReadPlan(tree, { models: {} }).plan }

const shell: MetaShell = {
  topBar: [planned(Menu({ label: 'Connect AI', children: Action({ name: 'editor' }) }))],
  actions: [{ name: 'editor', label: 'Editor', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'editor_steps' }] } }],
}

const ShellApp = () => {
  const [client] = useState(() => fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, dialogs: [steps], reader: { id: 'story', roles: ['admin'] } }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Steps that end with Done', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

export const Done: StoryObj = { name: 'Steps whose button reads Done', render: () => <ShellApp /> }

export const DoneChecks: StoryObj = {
  ...Done,
  name: 'Steps whose button reads Done (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect AI' }))
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Editor' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Connect your editor' }))
    expect(dialog.queryByRole('button', { name: 'Close' })).toBeNull()
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Connect your editor' })).toBeNull())
  },
}

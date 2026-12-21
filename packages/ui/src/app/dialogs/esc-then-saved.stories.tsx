import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Input, Page, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { ReloadPageProvider } from './reload-page'

const meta = { title: 'Composed pages/A save that ends after Esc', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Set assistant key: closed with Esc while it saves, the save that then goes through still loads the page in full
const settings = page('settings', Page({ title: 'App', children: Action({ name: 'set_key' }) }), {
  actions: (a) => [a.flow('set_key', { label: 'Set assistant key', reload: true, steps: [{ dialog: 'key' }, { call: 'set-key', body: { key: '{{@form.key}}' } }] })],
}).toModel()
// Move to another server: it keeps focus where it was as it opens, and holds itself while the move runs
const moving = page('moving', Page({ title: 'App', children: Action({ name: 'move' }) }), {
  actions: (a) => [a.flow('move', { label: 'Move', steps: [{ dialog: 'move' }, { call: 'move-app' }] })],
}).toModel()
const moveTree = dialog('move', Dialog({ title: 'Move to another server', holdClose: true, initialFocus: 'none', children: Input({ name: 'reason', label: 'Reason' }) })).toModel().tree

const tree = dialog('key', Dialog({ title: 'Set assistant key', holdCancel: true, children: Input({ name: 'key', label: 'API key' }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'key', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }, { name: 'move', tree: moveTree, reads: compileReadPlan(moveTree as LayoutNode, { models: {} }).plan }]

let release: () => void = () => {}
let reloads = 0

const Settings = ({ url = '/settings' }: { url?: string }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }, { ...moving, reads: compileReadPlan(moving.tree, { models: {} }).plan }], dialogs }).client
    const invoke = () => new Promise((done) => (release = () => done({ ok: true })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <ReloadPageProvider reload={() => (reloads += 1)}>
      <div className="min-h-screen">
        <App client={client} auth={session} initialUrl={url} />
      </div>
    </ReloadPageProvider>
  )
}

export const Reloads: StoryObj = {
  name: 'Closed with Esc while it saves, it still loads the page once saved (checks)',
  render: () => <Settings />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    reloads = 0
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Set assistant key' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Set assistant key' }))
    await userEvent.type(body.getByRole('textbox', { name: 'API key' }), 'sk-1')
    await userEvent.click(body.getByRole('button', { name: 'Set assistant key' }))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Set assistant key' })).toBeNull())
    release()
    await waitFor(() => expect(reloads).toBe(1))
  },
}

export const Held: StoryObj = {
  name: 'Keeps focus where it was, and Esc does nothing while it moves (checks)',
  render: () => <Settings url="/moving" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const opener = await within(canvasElement).findByRole('button', { name: 'Move' })
    await userEvent.click(opener)
    const body = within(await within(document.body).findByRole('dialog', { name: 'Move to another server' }))
    expect(document.activeElement).toBe(opener)
    await userEvent.click(body.getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(body.getByRole('button', { name: 'Cancel' })).toBeDisabled())
    await userEvent.keyboard('{Escape}')
    expect(within(document.body).getByRole('dialog', { name: 'Move to another server' })).toBeVisible()
    release()
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Move to another server' })).toBeNull())
  },
}

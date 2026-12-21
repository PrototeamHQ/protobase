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
const tree = dialog('key', Dialog({ title: 'Set assistant key', holdCancel: true, children: Input({ name: 'key', label: 'API key' }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'key', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

let release: () => void = () => {}
let reloads = 0

const Settings = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }], dialogs }).client
    const invoke = () => new Promise((done) => (release = () => done({ ok: true })))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <ReloadPageProvider reload={() => (reloads += 1)}>
      <div className="min-h-screen">
        <App client={client} auth={session} initialUrl="/settings" />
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

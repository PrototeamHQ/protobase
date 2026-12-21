import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, FunctionData, Input, Page, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A dialog that opens once read', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Set mail server: it opens once the app's mail server is read, its fields filled from it
const settings = page('settings', Page({ title: 'App', children: Action({ name: 'set_mail' }) }), {
  actions: (a) => [a.flow('set_mail', { label: 'Set mail server', steps: [{ dialog: 'mail' }, { call: 'set-mail', body: { host: '{{@form.host}}' } }] })],
}).toModel()
const tree = dialog('mail', Dialog({ title: 'Set mail server', opensAfterRead: true, children: FunctionData({ name: 'server', function: 'mail-server', children: Input({ name: 'host', label: 'Host', defaultValue: '{{host}}' }) }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'mail', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const waiting: Array<() => void> = []
const answer = () => waiting.splice(0).forEach((done) => done())

const Settings = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }], dialogs }).client
    const invoke = (name: string) => (name === 'mail-server' ? new Promise((done) => waiting.push(() => done({ host: 'smtp.lab.example' }))) : Promise.resolve({ ok: true }))
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/settings" />
    </div>
  )
}

export const OpensOnceRead: StoryObj = {
  name: 'Opens once its read answered, filled in (checks)',
  render: () => <Settings />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Set mail server' }))
    await new Promise((done) => setTimeout(done, 200))
    expect(within(document.body).queryByRole('dialog', { name: 'Set mail server' })).toBeNull()
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0))
    expect(within(document.body).queryByRole('dialog', { name: 'Set mail server' })).toBeNull()
    answer()
    const body = within(await within(document.body).findByRole('dialog', { name: 'Set mail server' }))
    await waitFor(() => expect(body.getByRole('textbox', { name: 'Host' })).toHaveValue('smtp.lab.example'))
  },
}

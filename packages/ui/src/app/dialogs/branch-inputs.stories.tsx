import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Dialog, Input, Page, Select, Show, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/One input in each branch', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Set assistant key: the model is a choice for one provider and typed for another, one input in each branch
const settings = page('settings', Page({ title: 'Settings', children: Action({ name: 'set_key' }) }), {
  actions: (a) => [a.flow('set_key', { label: 'Set assistant key', steps: [{ dialog: 'key' }, { call: 'set-key', body: { provider: '{{@form.provider}}', model: '{{@form.model}}' } }] })],
}).toModel()

const tree = dialog(
  'key',
  Dialog({
    title: 'Set assistant key',
    children: [
      Select({ name: 'provider', label: 'Provider', choices: [{ id: 'listed', name: 'Listed' }, { id: 'other', name: 'Other' }], defaultValue: 'listed' }),
      Show({ when: "@form.provider = 'listed'", fallback: Input({ name: 'model', label: 'Model name' }), children: Select({ name: 'model', label: 'Model', choices: [{ id: 'small', name: 'Small' }, { id: 'large', name: 'Large' }] }) }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'key', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const posted: unknown[] = []

const Settings = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (_name: string, options?: InvokeOptions) => {
      posted.push(options?.body)
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/settings" />
    </div>
  )
}

export const Branches: StoryObj = {
  name: 'The input of the branch that shows is the one the form sends (checks)',
  render: () => <Settings />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    posted.length = 0
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Set assistant key' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Set assistant key' }))
    await userEvent.selectOptions(body.getByRole('combobox', { name: 'Provider' }), 'other')
    await userEvent.type(await body.findByRole('textbox', { name: 'Model name' }), 'custom-7')
    await userEvent.click(body.getByRole('button', { name: 'Set assistant key' }))
    await waitFor(() => expect(posted).toEqual([{ provider: 'other', model: 'custom-7' }]))
  },
}

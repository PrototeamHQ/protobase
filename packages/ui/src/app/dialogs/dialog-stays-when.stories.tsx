import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Page, Select, Show, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A dialog that stays when its change did nothing', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Upgrade: a change that left the app on its plan keeps the dialog open to say why, from what the call answered; one
// that went through closes it
const apps = page('apps', Page({ title: 'Apps', children: Action({ name: 'upgrade' }) }), {
  actions: (a) => [a.flow('upgrade', { label: 'Upgrade', steps: [{ dialog: 'plans' }, { call: 'change-plan', name: 'change', body: { plan: '{{@form.plan}}' } }] })],
}).toModel()

const tree = dialog(
  'plans',
  Dialog({
    title: 'Plans',
    stays: '@data.change.unchanged = true',
    children: [
      Select({ name: 'plan', label: 'Plan', choices: [{ id: 'starter', name: 'Starter' }, { id: 'pro', name: 'Pro' }] }),
      Show({ when: '@form.sent', children: Text({ children: 'Still on your plan: {{@action.upgrade.answer.change.reason}}' }) }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'plans', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const Apps = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...apps, reads: compileReadPlan(apps.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (_name: string, options?: { body?: unknown }) =>
      (options?.body as { plan?: string }).plan === 'starter' ? { unchanged: true, reason: 'the app uses its own database server' } : { unchanged: false }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/apps" />
    </div>
  )
}

export const StaysWhenUnchanged: StoryObj = {
  name: 'Open to say why the app stayed, closed once it moved (checks)',
  render: () => <Apps />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Upgrade' }))
    let body = within(await within(document.body).findByRole('dialog'))
    await userEvent.selectOptions(body.getByRole('combobox', { name: 'Plan' }), 'starter')
    await userEvent.click(body.getByRole('button', { name: 'Upgrade' }))
    expect(await body.findByText('Still on your plan: the app uses its own database server')).toBeVisible()
    await userEvent.click(body.getByRole('button', { name: 'Close' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Upgrade' }))
    body = within(await within(document.body).findByRole('dialog'))
    await userEvent.selectOptions(body.getByRole('combobox', { name: 'Plan' }), 'pro')
    await userEvent.click(body.getByRole('button', { name: 'Upgrade' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
  },
}

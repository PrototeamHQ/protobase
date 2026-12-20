import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Box, ChoiceButton, Dialog, FieldItems, FunctionData, Page, RecordRepeater, Show, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A dialog its tiles answer', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Upgrade: the plans dialog has Close alone, each tile's own button the way on; Starter is held where the app cannot
// move to it, and a refused change says why in its own tile, the dialog open
const apps = page('apps', Page({ title: 'Apps', children: Action({ name: 'upgrade' }) }), {
  actions: (a) => [a.flow('upgrade', { label: 'Upgrade', steps: [{ dialog: 'plans' }, { call: 'change-plan', body: { plan: '{{@form.plan}}' } }] })],
}).toModel()

const tile = Box({
  className: 'rounded border p-3',
  children: [
    Text({ children: '{{name}}' }),
    ChoiceButton({ name: 'plan', value: '{{id}}', label: 'Change to {{name}}', disabled: 'blocked' }),
    Show({ when: '@form.failed AND id = @form.plan', children: Text({ className: 'text-danger-text', children: '{{@form.error}}' }) }),
  ],
})
const tree = dialog('plans', Dialog({ title: 'Plans', button: false, children: FunctionData({ name: 'plans', function: 'plans', children: FieldItems({ source: 'plans', children: RecordRepeater({ children: tile }) }) }) })).toModel().tree
const dialogs: DialogModel[] = [{ name: 'plans', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const Apps = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...apps, reads: compileReadPlan(apps.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string) => {
      if (name === 'plans') return { plans: [{ id: 'starter', name: 'Starter', blocked: true }, { id: 'pro', name: 'Pro', blocked: false }] }
      throw new Error('The card was declined')
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/apps" />
    </div>
  )
}

export const Tiles: StoryObj = {
  name: 'Close alone, a held tile, and a refusal in its own tile (checks)',
  render: () => <Apps />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Upgrade' }))
    const body = within(await within(document.body).findByRole('dialog'))
    await waitFor(() => expect(body.getByRole('button', { name: 'Change to Pro' })).toBeVisible())
    // No button of its own beside Close
    expect(body.queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(body.queryByRole('button', { name: 'Upgrade' })).toBeNull()
    expect(body.getByRole('button', { name: 'Close' })).toBeVisible()
    expect(body.getByRole('button', { name: 'Change to Starter' })).toBeDisabled()
    await userEvent.click(body.getByRole('button', { name: 'Change to Pro' }))
    await waitFor(() => expect(body.getAllByText('The card was declined').length).toBeGreaterThan(0))
    const said = body.getAllByText('The card was declined').find((element) => element.closest('.rounded.border'))
    expect(said?.closest('.rounded.border')).toHaveTextContent('Pro')
  },
}

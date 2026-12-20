import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions, type MetaShell } from '@protobase/client'
import { ChoiceButton, Column, Dialog, FieldItems, FunctionData, RecordRepeater, Text, compileReadPlan, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// An Upgrade dialog of plan tiles, one per plan a function answers, each with its own Choose: the flow's checkout call
// reads the plan of the tile pressed.

const meta = { title: 'App shell/Plan tiles', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })

const tiles: LayoutNode = Dialog({
  title: 'Choose a plan',
  children: FunctionData({
    name: 'plans',
    function: 'app-plans',
    children: FieldItems({ source: 'plans', children: RecordRepeater({ children: Column({ className: 'gap-2 rounded-md border p-3', children: [Text({ as: 'strong', children: '{{name}}' }), Text({ children: '{{price}}' }), ChoiceButton({ name: 'plan', value: '{{id}}', label: 'Choose' })] }) }) }),
  }),
})
const planTiles: DialogModel = { name: 'plan_tiles', tree: tiles, reads: compileReadPlan(tiles, { models: {} }).plan }
const shell: MetaShell = { actions: [{ name: 'upgrade', label: 'Upgrade', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'plan_tiles' }, { call: 'app-checkout', name: 'checkout', body: { plan: '{{@form.plan}}' } }, { go: '{{@data.checkout.path}}' }] } }] }

/** What each call posted, by the call. */
const posts: Record<string, unknown> = {}

const ShellApp = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, dialogs: [planTiles], reader: { id: 'story', roles: ['admin'] } }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'app-plans') return { plans: [{ id: 'pro', name: 'Pro', price: '€12 a month' }, { id: 'team', name: 'Team', price: '€40 a month' }] }
      posts[name] = options?.body
      return { path: '/orders/4' }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

export const ChooseOnATile: StoryObj = {
  name: 'Each plan tile answers the dialog with its own plan (checks)',
  render: () => <ShellApp />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Upgrade' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Choose a plan' }))
    expect(await dialog.findByText('€40 a month')).toBeVisible()
    const chooses = dialog.getAllByRole('button', { name: 'Choose' })
    expect(chooses).toHaveLength(2)
    await userEvent.click(chooses[1]!)
    await waitFor(() => expect(posts['app-checkout']).toEqual({ plan: 'team' }))
    await waitFor(async () => expect(await canvas.findByRole('heading', { name: 'SO-2044', level: 1 })).toBeVisible())
  },
}

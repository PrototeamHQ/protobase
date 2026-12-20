import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions, type MetaShell } from '@protobase/client'
import { Dialog, Segmented, Select, compileReadPlan, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// Upgrade asks for the plan; Pro and Business then ask which app is production, which Starter skips, and both go on to
// the checkout with what was chosen.

const meta = { title: 'App shell/Steps that run while a condition holds', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })

const dialogOf = (name: string, tree: LayoutNode): DialogModel => ({ name, tree, reads: compileReadPlan(tree, { models: {} }).plan })
const plans = dialogOf('plans', Dialog({ title: 'Choose a plan', children: Select({ name: 'plan', label: 'Plan', required: true, choices: [{ id: 'starter', name: 'Starter' }, { id: 'pro', name: 'Pro' }, { id: 'business', name: 'Business' }] }) }))
const production = dialogOf('production', Dialog({ title: 'Which one is production?', children: Segmented({ name: 'production', label: 'Production', choices: [{ id: 'keep', name: 'This app' }, { id: 'swap', name: 'Its copy' }], defaultValue: 'keep' }) }))

const shell: MetaShell = {
  actions: [
    {
      name: 'upgrade',
      label: 'Upgrade',
      bulk: false,
      run: { kind: 'flow', steps: [{ dialog: 'plans' }, { dialog: 'production', when: "@form.plan != 'starter'" }, { call: 'app-checkout', name: 'checkout', body: { plan: '{{@form.plan}}', production: '{{@form.production}}' } }, { go: '{{@data.checkout.path}}' }] },
    },
  ],
}

/** What each call posted, by the call. */
const posts: Record<string, unknown> = {}

const ShellApp = () => {
  const [client] = useState(() => {
    delete posts['app-checkout']
    const base = fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, dialogs: [plans, production], reader: { id: 'story', roles: ['admin'] } }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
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

const choose = async (canvasElement: HTMLElement, plan: string) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Upgrade' }))
  const dialog = within(await within(document.body).findByRole('dialog', { name: 'Choose a plan' }))
  await userEvent.selectOptions(await dialog.findByRole('combobox', { name: 'Plan' }), plan)
  await userEvent.click(dialog.getByRole('button', { name: 'Upgrade' }))
}

export const ProAsksForProduction: StoryObj = {
  name: 'Pro asks which app is production, then goes to the checkout (checks)',
  tags: ['play', '!dev'],
  render: () => <ShellApp />,
  play: async ({ canvasElement }) => {
    await choose(canvasElement, 'pro')
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Which one is production?' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Its copy' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Upgrade' }))
    await waitFor(() => expect(posts['app-checkout']).toEqual({ plan: 'pro', production: 'swap' }))
    expect(await within(canvasElement).findByRole('heading', { name: 'SO-2044', level: 1 })).toBeVisible()
  },
}

export const StarterSkipsIt: StoryObj = {
  name: 'Starter skips the question and goes to the checkout (checks)',
  tags: ['play', '!dev'],
  render: () => <ShellApp />,
  play: async ({ canvasElement }) => {
    await choose(canvasElement, 'starter')
    await waitFor(() => expect(posts['app-checkout']).toEqual({ plan: 'starter' }))
    expect(within(document.body).queryByRole('dialog', { name: 'Which one is production?' })).toBeNull()
    expect(await within(canvasElement).findByRole('heading', { name: 'SO-2044', level: 1 })).toBeVisible()
  },
}

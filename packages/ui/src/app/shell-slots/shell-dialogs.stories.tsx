import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Banner, CopyButton, Dialog, FunctionData, Select, Segmented, Show, Text, UrlField, compileReadPlan, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// The shell of a hosting platform's plugin: Upgrade shows only for someone who pays for the app's workspace, as a read
// of the shell answers per reader, and opens a dialog of plans whose button goes to the checkout; a banner thanks them
// on their way back. "Use this template" opens a dialog of steps to copy, in two tabs.

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {}, data: ['billing'] }).plan })
const dialogOf = (name: string, tree: LayoutNode): DialogModel => ({ name, tree, reads: compileReadPlan(tree, { models: {} }).plan })

const plans = dialogOf('plans', Dialog({ title: 'Choose a plan', description: 'Pick the plan for this app.', children: Select({ name: 'plan', label: 'Plan', required: true, choices: { function: 'app-plans' } }) }))

const template = dialogOf(
  'template',
  Dialog({
    title: 'Use the Sales template',
    description: 'Start an app of your own from it.',
    children: FunctionData({
      name: 'steps',
      function: 'template-steps',
      children: [
        Segmented({ name: 'how', label: 'How to start it', choices: [{ id: 'ai', name: 'Using AI' }, { id: 'cli', name: 'Using CLI' }], defaultValue: 'ai' }),
        Show({ when: "@form.how = 'ai'", children: [Text({ children: 'Add this address to your AI chat:' }), Text({ children: UrlField({ source: 'connector_url', content: 'Add to your AI chat' }) }), CopyButton({ value: '{{mcp_url}}', label: 'Copy the MCP server address' })] }),
        Show({ when: "@form.how = 'cli'", children: [Text({ children: 'Run this in a terminal:' }), CopyButton({ value: '{{command}}', label: 'Copy the command' })] }),
      ],
    }),
  }),
)

const shell: MetaShell = {
  data: { billing: { function: 'app-billing' } },
  banner: [planned(Banner({ tone: 'success', title: 'Thanks for upgrading', param: 'upgrade', value: 'done', children: Text({ children: 'Your app is on the {{@data.billing.plan_name}} plan.' }) }))],
  actions: [
    { name: 'upgrade', label: 'Upgrade', bulk: false, when: '@data.billing.payer = true', run: { kind: 'flow', steps: [{ dialog: 'plans' }, { call: 'app-checkout', name: 'checkout', body: { plan: '{{@form.plan}}' } }, { go: '{{@data.checkout.path}}' }] } },
    { name: 'use_template', label: 'Use this template', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'template' }] } },
  ],
}

// The platform's functions as the server answers them; the checkout answers a path of the app, which the go step follows in place
const answers = (payer: boolean): Record<string, unknown> => ({
  'app-billing': { payer, plan_name: 'Pro' },
  'app-plans': [{ id: 'pro', name: 'Pro, €12 a month' }, { id: 'team', name: 'Team, €40 a month' }],
  'app-checkout': { path: '/orders/4' },
  'template-steps': { mcp_url: 'https://platform.example/mcp', connector_url: 'https://chat.example/connectors?url=https%3A%2F%2Fplatform.example%2Fmcp', command: 'npm create protobase my-sales -- --preset sales' },
})

const ShellApp = ({ payer = true, url = '/invoices' }: { payer?: boolean; url?: string }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, dialogs: [plans, template], reader: { id: 'story', roles: ['admin'] } }).client
    const invoke = async (name: string) => answers(payer)[name]
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={url} workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Shell dialogs', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

/** Upgrade shows for someone who pays, opens the plans, and goes where the checkout call answers. */
export const Upgrade: StoryObj = {
  render: () => <ShellApp />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Upgrade' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Choose a plan' }))
    await userEvent.selectOptions(await dialog.findByRole('combobox', { name: 'Plan' }), 'team')
    await userEvent.click(dialog.getByRole('button', { name: 'Upgrade' }))
    await waitFor(async () => expect(await canvas.findByRole('heading', { name: 'SO-2044', level: 1 })).toBeVisible())
  },
}

/** Someone who does not pay for the workspace gets no Upgrade, as the shell's read answers for them. */
export const NoUpgradeForOthers: StoryObj = {
  render: () => <ShellApp payer={false} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('button', { name: 'Use this template' })).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Upgrade' })).toBeNull()
  },
}

/** Back from the checkout, the banner thanks them once, naming the plan the read answers, and leaves the address. */
export const CheckoutReturn: StoryObj = {
  render: () => <ShellApp url="/invoices?upgrade=done" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Thanks for upgrading')).toBeVisible()
    expect(await canvas.findByText('Your app is on the Pro plan.')).toBeVisible()
  },
}

/** "Use this template" shows steps to copy in two tabs, with Close alone, as it runs nothing. */
export const UseTemplate: StoryObj = {
  render: () => <ShellApp />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Use this template' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Use the Sales template' }))
    expect(await dialog.findByRole('link', { name: 'Add to your AI chat' })).toHaveAttribute('href', 'https://chat.example/connectors?url=https%3A%2F%2Fplatform.example%2Fmcp')
    expect(dialog.getByRole('button', { name: 'Copy the MCP server address' })).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: 'Using CLI' }))
    expect(await dialog.findByRole('button', { name: 'Copy the command' })).toBeVisible()
    expect(dialog.queryByRole('button', { name: 'Use this template' })).toBeNull()
    // The dialog's own Close, the last; a phone's sheet has a close button of its own at its top
    await userEvent.click(dialog.getAllByRole('button', { name: 'Close' }).at(-1)!)
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull())
  },
}

/** On a phone the dialog is a sheet, its tabs and copy buttons as on a desktop. */
export const UseTemplateOnPhone: StoryObj = {
  ...UseTemplate,
  tags: ['play', 'phone'],
}

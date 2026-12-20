import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Banner, Show, Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// Back from a payment page at `?upgrade=done`, the shell's billing read reads again every second until the payment is
// confirmed, at most a few times, and holds nothing until then: Upgrade does not show while the platform waits for the
// payment provider, though the banner takes `upgrade` out of the address at once.

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {}, data: ['billing'] }).plan })

const shellOf = (times: number): MetaShell => ({
  data: { billing: { function: 'app-billing', query: { upgrade: '{{@params.upgrade}}' }, poll: { when: "@params.upgrade = 'done'", until: '@data.billing.subscribed = true', every: 1, times } } },
  topBar: [planned(Show({ when: '@data.billing.subscribed = true', children: Text({ as: 'span', children: 'On the {{@data.billing.plan_name}} plan' }) }))],
  banner: [planned(Banner({ tone: 'info', title: 'Confirming your payment', param: 'upgrade', value: 'done', children: Text({ children: 'This takes a few seconds.' }) }))],
  actions: [{ name: 'upgrade', label: 'Upgrade', bulk: false, when: '@data.billing.subscribed = false', run: { kind: 'link', href: 'https://pay.example/checkout' } }],
})

/** What the page asked the billing function, so a play can count the reads. */
const asked: Array<Record<string, string>> = []

// The payment is confirmed from the `confirmedAt`th read on; never without one
const ShellApp = ({ url, confirmedAt, times = 5 }: { url: string; confirmedAt?: number; times?: number }) => {
  const [client] = useState(() => {
    asked.length = 0
    const base = fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell: shellOf(times), reader: { id: 'story', roles: ['admin'] } }).client
    const invoke = async (name: string, options?: { query?: Record<string, string> }) => {
      if (name !== 'app-billing') throw new Error(`no function ${name}`)
      asked.push(options?.query ?? {})
      return { subscribed: confirmedAt !== undefined && asked.length >= confirmedAt, plan_name: 'Pro' }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={url} workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Shell read poll', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Back from the payment: no Upgrade while it waits, then the plan once the third read confirms it. */
export const Confirming: StoryObj = {
  render: () => <ShellApp url="/invoices?upgrade=done" confirmedAt={3} />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Confirming your payment')).toBeVisible()
    await wait(1200)
    expect(canvas.queryByRole('link', { name: 'Upgrade' })).toBeNull()
    expect(await canvas.findByText('On the Pro plan', undefined, { timeout: 5000 })).toBeVisible()
    expect(canvas.queryByRole('link', { name: 'Upgrade' })).toBeNull()
    // It read at the address it started at, though the banner took `upgrade` out of it, and stopped once confirmed
    expect(asked.slice(0, 3)).toEqual([{ upgrade: 'done' }, { upgrade: 'done' }, { upgrade: 'done' }])
    const reads = asked.length
    await wait(1500)
    expect(asked.length).toBe(reads)
  },
}

/** A payment never confirmed: after its last read the read holds that answer, and Upgrade shows again. */
export const NeverConfirmed: StoryObj = {
  render: () => <ShellApp url="/invoices?upgrade=done" times={2} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await wait(500)
    expect(canvas.queryByRole('link', { name: 'Upgrade' })).toBeNull()
    expect(await canvas.findByRole('link', { name: 'Upgrade' }, { timeout: 5000 })).toBeVisible()
    await waitFor(() => expect(asked.length).toBe(2))
  },
}

/** Any other page reads it once, without the parameter, which the address does not have, and shows Upgrade at once. */
export const OtherPage: StoryObj = {
  render: () => <ShellApp url="/invoices" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('link', { name: 'Upgrade' })).toBeVisible()
    await wait(1500)
    expect(asked).toEqual([{}])
  },
}

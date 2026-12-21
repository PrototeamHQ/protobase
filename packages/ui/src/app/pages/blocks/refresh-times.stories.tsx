import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Banner, FunctionData, Page, Refresh, Show, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A Billing page back from a payment page at `?upgrade=done`: it reads the billing again every second until the
// payment is confirmed, at most three times, and then says to reload; the address notice takes `upgrade` away at once.

const meta = { title: 'Composed pages/Refresh until a condition holds', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const billing = page(
  'billing',
  Page({
    title: 'Billing',
    params: ['upgrade'],
    children: [
      Banner({ tone: 'info', title: 'Back from the payment', param: 'upgrade', value: 'done', children: Text({ children: 'Confirming it now.' }) }),
      FunctionData({
        name: 'billing',
        function: 'workspace-billing',
        children: Refresh({
          every: 1,
          when: "@params.upgrade = 'done'",
          until: '@data.billing.subscribed = true',
          times: 3,
          ranOut: Text({ children: 'Not confirmed yet. Reload in a minute.' }),
          children: [Show({ when: '@data.billing.subscribed = true', children: Text({ children: 'Your plan is active.' }) }), Show({ when: '@data.billing.subscribed = false', children: Text({ children: 'Waiting for the payment.' }) })],
        }),
      }),
    ],
  }),
)

/** How many times the page read the billing. */
let reads = 0

const Console = ({ url, confirmedAt, slowLast = false }: { url: string; confirmedAt?: number; slowLast?: boolean }) => {
  const [client] = useState(() => {
    reads = 0
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [billing.toModel()], rows: { notes: [] } }).client
    const invoke = async () => {
      reads += 1
      // The last read takes a while to answer
      if (slowLast && reads === 4) await new Promise((resolve) => setTimeout(resolve, 800))
      return { subscribed: confirmedAt !== undefined && reads >= confirmedAt }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={url} />
    </div>
  )
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const Confirmed: StoryObj = {
  name: 'Back from the payment, it reads again until the plan is active (checks)',
  render: () => <Console url="/billing?upgrade=done" confirmedAt={3} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Waiting for the payment.')).toBeInTheDocument()
    expect(await canvas.findByText('Your plan is active.', undefined, { timeout: 5000 })).toBeInTheDocument()
    const done = reads
    await wait(1500)
    expect(reads).toBe(done)
  },
}

export const RanOut: StoryObj = {
  name: 'A payment never confirmed reads three times more, then says to reload (checks)',
  render: () => <Console url="/billing?upgrade=done" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Not confirmed yet. Reload in a minute.', undefined, { timeout: 6000 })).toBeInTheDocument()
    await waitFor(() => expect(reads).toBe(4))
    await wait(1500)
    expect(reads).toBe(4)
  },
}

export const LastTry: StoryObj = {
  name: 'A payment confirmed on the last read shows the plan active, not the reload line (checks)',
  render: () => <Console url="/billing?upgrade=done" confirmedAt={4} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Your plan is active.', undefined, { timeout: 6000 })).toBeInTheDocument()
    await waitFor(() => expect(canvas.queryByText('Not confirmed yet. Reload in a minute.')).toBeNull())
    expect(reads).toBe(4)
  },
}

export const SlowLastTry: StoryObj = {
  name: 'While the last read is answering, the reload line waits for it (checks)',
  render: () => <Console url="/billing?upgrade=done" confirmedAt={4} slowLast />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(reads).toBe(4), { timeout: 6000 })
    // The last read went, and has not answered yet
    await wait(300)
    expect(canvas.queryByText('Not confirmed yet. Reload in a minute.')).toBeNull()
    expect(await canvas.findByText('Your plan is active.', undefined, { timeout: 3000 })).toBeInTheDocument()
    expect(canvas.queryByText('Not confirmed yet. Reload in a minute.')).toBeNull()
  },
}

export const NotBackFromAPayment: StoryObj = {
  name: 'Without the return mark it reads once (checks)',
  render: () => <Console url="/billing" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('Waiting for the payment.')).toBeInTheDocument()
    await wait(2000)
    expect(reads).toBe(1)
  },
}

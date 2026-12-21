import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Banner, FunctionData, Page, Refresh, Show, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// Back from a payment: a notice in the corner spins while it waits for the payment's confirmation, its line following
// what each read finds, goes by itself once confirmed, closes with its ×, and stays with advice to reload when it never is

const meta = { title: 'Composed pages/Corner notice back from a payment', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const billing = page(
  'billing',
  Page({
    title: 'Billing',
    params: ['upgrade'],
    children: Banner({
      tone: 'info',
      corner: true,
      closesAfter: 1,
      param: 'upgrade',
      value: 'done',
      children: FunctionData({
        name: 'billing',
        function: 'workspace-billing',
        children: Refresh({
          every: 1,
          until: '@data.billing.subscribed = true',
          times: 3,
          ranOut: Text({ children: 'Not confirmed yet. Reload in a minute.' }),
          children: [Show({ when: '@data.billing.subscribed = true', children: Text({ children: 'Thanks, your plan is active.' }) }), Show({ when: '@data.billing.subscribed = false', children: Text({ children: 'Confirming the payment…' }) })],
        }),
      }),
    }),
  }),
)

let reads = 0

const Console = ({ confirmedAt }: { confirmedAt?: number }) => {
  const [client] = useState(() => {
    reads = 0
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [billing.toModel()], rows: { notes: [] } }).client
    const invoke = async () => {
      reads += 1
      return { subscribed: confirmedAt !== undefined && reads >= confirmedAt }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/billing?upgrade=done" />
    </div>
  )
}

export const Confirmed: StoryObj = {
  name: 'Spins until confirmed, then goes by itself (checks)',
  render: () => <Console confirmedAt={2} />,
  tags: ['play', '!dev'],
  play: async () => {
    const body = within(document.body)
    const notice = await body.findByText('Confirming the payment…')
    await waitFor(() => expect(notice.closest('section')!.querySelector('.animate-spin')).not.toBeNull())
    expect(await body.findByText('Thanks, your plan is active.', undefined, { timeout: 5000 })).toBeVisible()
    await waitFor(() => expect(body.queryByText('Thanks, your plan is active.')).toBeNull(), { timeout: 3000 })
  },
}

export const NeverConfirmed: StoryObj = {
  name: 'Never confirmed, it stays with advice to reload, and closes with its × (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async () => {
    const body = within(document.body)
    expect(await body.findByText('Not confirmed yet. Reload in a minute.', undefined, { timeout: 6000 })).toBeVisible()
    await new Promise((done) => setTimeout(done, 1500))
    expect(body.getByText('Not confirmed yet. Reload in a minute.')).toBeVisible()
    await userEvent.click(body.getByRole('button', { name: 'Close the notice' }))
    expect(body.queryByText('Not confirmed yet. Reload in a minute.')).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...NeverConfirmed, name: 'On a phone', tags: ['play', 'phone'] }

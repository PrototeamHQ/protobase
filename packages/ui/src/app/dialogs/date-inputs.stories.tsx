import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Dialog, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Dates', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'sam@example.test', name: 'Sam Lee', role: 'admin' })

// Invoicing an order: the issue date starts at the order's date and the due date is asked, both as a date field takes them

const orders = resource('orders')
  .table('orders')
  .fields({ id: f.integer().readOnly().filterable().sortable(), number: f.text(), ordered_on: f.date() })
  .primaryKey((r) => r.id)
const model = orders.toModel()

const tree = dialog(
  'invoice_order',
  Dialog({
    title: 'Invoice this order',
    children: [
      Input({ name: 'issued_on', label: 'Issue date', type: 'date', required: true, defaultValue: '{{ordered_on}}' }),
      Input({ name: 'due_on', label: 'Due date', type: 'date', required: true }),
    ],
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'invoice_order', resource: 'orders', tree, reads: compileReadPlan(tree, { models: { orders: model }, root: 'orders' }).plan }]

const ordersView = view<typeof orders>('orders')
  .names({ singular: 'Order', plural: 'Orders' })
  .title((r) => r.number)
  .actions((a) => [a.flow('invoice_order', { label: 'Invoice', steps: [{ dialog: 'invoice_order' }, { call: 'invoice-order', body: { id: '{{id}}', issued_on: '{{@form.issued_on}}', due_on: '{{@form.due_on}}' } }] })])

const OrderPage = () => {
  const [posted, setPosted] = useState<unknown>()
  const [client] = useState(() => {
    const base = fakeApi({ resources: [model], views: [ordersView.toModel()], rows: { orders: [{ id: 7, number: 'SO-7', ordered_on: '2026-12-18' }] }, dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name !== 'invoice-order') throw new Error(`no function ${name}`)
      setPosted(options?.body)
      return { id: 1 }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/orders/7" />
      {posted !== undefined && <output aria-label="Posted">{JSON.stringify(posted)}</output>}
    </div>
  )
}

const open = async (canvasElement: HTMLElement) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Invoice' }))
  return within(await within(document.body).findByRole('dialog', { name: 'Invoice this order' }))
}

/** The dialog as it opens. */
export const InvoiceOrder: StoryObj = { name: 'Ask for dates', render: () => <OrderPage />, play: async ({ canvasElement }) => void (await open(canvasElement)) }

export const Checks: StoryObj = {
  render: () => <OrderPage />,
  name: 'A date starts from the record, refuses what is no date, and posts as YYYY-MM-DD (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement)
    expect(dialog.getByRole('textbox', { name: 'Issue date' })).toHaveValue('2026-12-18')
    const due = dialog.getByRole('textbox', { name: 'Due date' })
    await userEvent.type(due, '2027-02-30')
    await userEvent.click(dialog.getByRole('button', { name: 'Invoice' }))
    expect(await dialog.findByText('Enter a date as YYYY-MM-DD')).toBeVisible()
    expect(within(canvasElement).queryByRole('status', { name: 'Posted' })).toBeNull()
    await userEvent.clear(due)
    await userEvent.type(due, '2027-01-17')
    await userEvent.click(dialog.getByRole('button', { name: 'Invoice' }))
    await waitFor(() => expect(within(canvasElement).getByRole('status', { name: 'Posted' })).toHaveTextContent('{"id":7,"issued_on":"2026-12-18","due_on":"2027-01-17"}'))
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import type { ActionInputModel, ActionModel, ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../guide/sales-domain'

const session = createStaticSession('story-token', { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' })

const inputs: ActionInputModel[] = [
  { name: 'due_on', kind: 'date', label: 'Due date', required: true, help: 'As YYYY-MM-DD.' },
  { name: 'bill_to', kind: 'choice', label: 'Bill to', required: false, resource: 'companies' },
  { name: 'delivery', kind: 'choice', label: 'Send by', required: true, default: 'email', options: [{ value: 'email', label: 'Email' }, { value: 'post', label: 'Post' }] },
  { name: 'address', kind: 'text', label: 'Postal address', required: true, multiline: true, when: "delivery = 'post'" },
  { name: 'reminders', kind: 'boolean', label: 'Send reminders', required: false, default: true },
]

// The server runs it: it creates a draft invoice of the order, due when the dialog says
const createInvoice: ActionModel = {
  name: 'createInvoice',
  label: 'Create invoice',
  icon: 'file-text',
  bulk: false,
  inputs,
  run: { kind: 'create', resource: 'invoices', values: { number: 'INV-{{number}}', company_id: '{{company_id}}', status: 'draft', due_at: '{{@form.due_on}}' } },
}

const views: ViewModel[] = salesViews.map((view) => (view.resource === 'orders' ? { ...view, actions: [...view.actions, createInvoice] } : view))

// A refusal of the server's that names an input, as its check of the answers answers it
const pastDue = () =>
  new ApiError({ type: 'urn:protobase:problem:invalid-input', title: 'Unprocessable Content', status: 422, detail: 'The due date has passed', errors: [{ field: 'due_on', message: 'The due date has passed' }] })

/** The answers the server got, and the invoices it made. */
let sent: Record<string, unknown> | undefined
let shown: ReturnType<typeof fakeApi> | undefined

const ActionInputsApp = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: salesResources, views, rows: salesRows })
    const createFrom = async (resource: string, key: string, action: string, answers: Record<string, unknown> = {}) => {
      if (answers.due_on === '2020-01-01') throw pastDue()
      sent = answers
      return base.client.createFrom(resource, key, action, answers)
    }
    const made = { ...base, client: { ...base.client, createFrom } as typeof base.client }
    shown = made
    return made
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/orders/1" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'Record page/Action inputs', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

export const Dialog: StoryObj = {
  render: () => <ActionInputsApp />,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Create invoice' }))
  },
}

export const Checks: StoryObj = {
  render: () => <ActionInputsApp />,
  name: 'Dialog (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    sent = undefined
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Create invoice' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Create invoice' }))
    // An input shows only while its `when` holds
    expect(dialog.queryByText('Postal address')).toBeNull()
    // "Send by" is the one combobox that is a select; "Bill to" is a picker of the companies
    const sendBy = dialog.getAllByRole('combobox').find((box) => box.tagName === 'SELECT')!
    expect(dialog.getAllByRole('combobox').length).toBeGreaterThan(1)
    await userEvent.selectOptions(sendBy, 'post')
    expect(await dialog.findByText('Postal address')).toBeVisible()

    // Required answers are asked for before anything is sent
    await userEvent.click(dialog.getByRole('button', { name: 'Create invoice' }))
    await waitFor(() => expect(dialog.getAllByText('Required')).toHaveLength(2))
    expect(sent).toBeUndefined()

    // The server's refusal shows under the input it is about, and the dialog stays open
    const [dueOn, address] = dialog.getAllByRole('textbox')
    await userEvent.type(dueOn!, '2020-01-01')
    await userEvent.type(address!, 'Stationsplein 1, Utrecht')
    await userEvent.click(dialog.getByRole('button', { name: 'Create invoice' }))
    expect(await dialog.findByText('The due date has passed')).toBeVisible()
    expect(within(document.body).getByRole('dialog', { name: 'Create invoice' })).toBeVisible()

    // A hidden input is left out of the answers the server gets, and the invoice is made with them
    await userEvent.selectOptions(sendBy, 'email')
    await userEvent.clear(dueOn!)
    await userEvent.type(dueOn!, '2026-11-01')
    await userEvent.click(dialog.getByRole('button', { name: 'Create invoice' }))
    await waitFor(() => expect(within(document.body).queryByRole('dialog', { name: 'Create invoice' })).toBeNull())
    expect(sent).toEqual({ due_on: '2026-11-01', bill_to: null, delivery: 'email', reminders: true })
    expect(shown!.rows.invoices!.at(-1)).toMatchObject({ number: 'INV-SO-2041', company_id: 1, status: 'draft', due_at: '2026-11-01' })
  },
}

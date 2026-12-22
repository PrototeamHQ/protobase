import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Close, Form, FunctionData, Input, Open, Page, Show, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// An app's address with "Change address" under it: the link opens a form in its place, whose Cancel closes it back to
// the link, and whose Save changes the address and goes back to it too

const meta = { title: 'Composed pages/A form opened from a link', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The link gives way to the form, so with `expanded: false` it says nothing of being open
const addressPage = (expanded?: false) =>
  page(
    'address',
    Page({
      title: 'Address',
      children: FunctionData({
        name: 'app',
        function: 'app-address',
        children: [
          Text({ children: '{{label}}.example.app' }),
          Show({ when: 'NOT @open.address', children: Open({ name: 'address', label: 'Change address', ...(expanded === false && { expanded }) }) }),
          Show({
            when: '@open.address',
            children: Form({ submit: 'Save', call: 'set-address', closes: 'address', body: { label: '{{@form.label}}' }, children: Input({ name: 'label', label: 'Address', required: true }), beside: Close({ name: 'address', label: 'Cancel' }) }),
          }),
        ],
      }),
    }),
  ).toModel()

const Address = ({ expanded }: { expanded?: false }) => {
  const [client] = useState(() => {
    let label = 'shop'
    const address = addressPage(expanded)
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...address, reads: compileReadPlan(address.tree, { models: {} }).plan }] }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'set-address') label = (options?.body as { label: string }).label
      return { label }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/address" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A link opens a form in its place, and Cancel or Save closes it back (checks)",
  render: () => <Address />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const change = await canvas.findByRole('button', { name: 'Change address' })
    expect(change).toHaveAttribute('aria-expanded', 'false')
    expect(canvas.queryByRole('textbox', { name: 'Address' })).toBeNull()

    // Cancel goes back to the link, nothing sent
    await userEvent.click(change)
    await userEvent.click(await canvas.findByRole('button', { name: 'Cancel' }))
    expect(await canvas.findByRole('button', { name: 'Change address' })).toBeVisible()
    expect(canvas.queryByRole('textbox', { name: 'Address' })).toBeNull()

    // Save changes it and goes back to the link, the new address shown
    await userEvent.click(canvas.getByRole('button', { name: 'Change address' }))
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Address' }), 'store')
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    expect(await canvas.findByRole('button', { name: 'Change address' })).toBeVisible()
    await waitFor(() => expect(canvas.getByText('store.example.app')).toBeVisible())
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A form opened from a link on a phone', tags: ['play', 'phone'] }

export const NotExpanded: StoryObj = {
  name: 'A link that gives way to its form says nothing of being open (checks)',
  render: () => <Address expanded={false} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const change = await canvas.findByRole('button', { name: 'Change address' })
    expect(change).not.toHaveAttribute('aria-expanded')
    await userEvent.click(change)
    expect(await canvas.findByRole('textbox', { name: 'Address' })).toBeVisible()
  },
}

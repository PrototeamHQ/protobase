import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { Form, Input, Page, Show, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// Change address: the server's refusal, which names no input, shows under the address in its help's place, holds the
// problem then typed back, and marks nothing invalid

const meta = { title: 'Page form/A refusal in an input’s help', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const address = page(
  'address',
  Page({
    title: 'Address',
    children: Form({
      submit: 'Change address',
      call: 'change-address',
      keepRefusal: true,
      body: { name: '{{@form.name}}' },
      children: [
        Input({ name: 'name', label: 'Address', required: true, live: true, takesRefusal: true, help: 'Lowercase letters, digits and hyphens', patterns: [{ match: '^[a-z0-9-]*$', text: 'Use lowercase letters, digits and hyphens' }] }),
        // `@form.error` reads the refusal the input says
        Show({ when: '@form.error:*', children: Text({ children: 'Pick another address.' }) }),
      ],
    }),
  }),
).toModel()

const Address = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...address, reads: compileReadPlan(address.tree, { models: {} }).plan }] }).client
    const invoke = async () => {
      throw new ApiError({ type: 'urn:protobase:problem:refused', title: 'Refused', status: 409, detail: 'That address is taken.' })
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
  name: 'The refusal shows in the help’s place, ahead of a problem then typed, without marking the input invalid (checks)',
  render: () => <Address />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const box = await canvas.findByRole('textbox', { name: 'Address' })
    await userEvent.type(box, 'acme')
    await userEvent.click(canvas.getByRole('button', { name: 'Change address' }))
    const refusal = await canvas.findByRole('alert')
    expect(refusal).toHaveTextContent('That address is taken.')
    expect(box).toHaveAccessibleDescription('That address is taken.')
    expect(box).not.toHaveAttribute('aria-invalid', 'true')
    // Not in the form's error box too, and the form's state still reads it
    expect(canvas.getAllByText('That address is taken.')).toHaveLength(1)
    expect(canvas.getByText('Pick another address.')).toBeVisible()
    // A problem typed after it stays back while the refusal shows
    await userEvent.type(box, 'X')
    expect(canvas.getByText('That address is taken.')).toBeVisible()
    expect(canvas.queryByText('Use lowercase letters, digits and hyphens')).toBeNull()
    expect(box).not.toHaveAttribute('aria-invalid', 'true')
    // Once sent again the refusal goes, and the live problem shows in its place
    await userEvent.click(canvas.getByRole('button', { name: 'Change address' }))
    await waitFor(() => expect(canvas.getByText('Use lowercase letters, digits and hyphens')).toBeVisible())
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { Form, Input, Page, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// Add user: the server's refusal stays while the person corrects the address, until they send again

const meta = { title: 'Page form/A refusal kept until the next send', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const users = page('users', Page({ title: 'Users', children: Form({ submit: 'Add user', call: 'add-user', keepRefusal: true, body: { email: '{{@form.email}}' }, children: Input({ name: 'email', label: 'Email', required: true }) }) })).toModel()

let tries = 0
const Users = () => {
  const [client] = useState(() => {
    tries = 0
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...users, reads: compileReadPlan(users.tree, { models: {} }).plan }] }).client
    const invoke = async () => {
      tries += 1
      if (tries === 1) throw new ApiError({ type: 'urn:protobase:problem:refused', title: 'Refused', status: 409, detail: 'That person is a user already.' })
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/users" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'The refusal stays while the person types, until the next send (checks)',
  render: () => <Users />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const email = await canvas.findByRole('textbox', { name: 'Email' })
    await userEvent.type(email, 'ana@example.com')
    await userEvent.click(canvas.getByRole('button', { name: 'Add user' }))
    expect(await canvas.findByText('That person is a user already.')).toBeVisible()
    // Typing again keeps it
    await userEvent.type(email, 'x')
    expect(canvas.getByText('That person is a user already.')).toBeVisible()
    // The next send clears it
    await userEvent.click(canvas.getByRole('button', { name: 'Add user' }))
    await waitFor(() => expect(canvas.queryByText('That person is a user already.')).toBeNull())
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A refusal kept until the next send, on a phone', tags: ['play', 'phone'] }

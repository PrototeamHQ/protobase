import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, Page, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// Add user: the browser's own check of the email is said as an alert, as its bubble is, and holds no button, so
// pressing Add user again moves the focus back to the email

const meta = { title: 'Page form/A browser check said as an alert', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const users = page('users', Page({ title: 'Users', children: Form({ submit: 'Add user', call: 'add-user', body: { email: '{{@form.email}}' }, children: Input({ name: 'email', label: 'Email', type: 'email', required: true, browserChecks: true }) }) })).toModel()

let sent = 0
const Users = () => {
  const [client] = useState(() => {
    sent = 0
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...users, reads: compileReadPlan(users.tree, { models: {} }).plan }] }).client
    return { ...base, invoke: async () => ((sent += 1), { ok: true }) } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/users" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'The refused email is an alert, and Add user stays pressable (checks)',
  render: () => <Users />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const email = await canvas.findByRole('textbox', { name: 'Email' })
    const add = canvas.getByRole('button', { name: 'Add user' })
    await userEvent.type(email, 'abc')
    await userEvent.click(add)
    await waitFor(() => expect(document.activeElement).toBe(email))
    const alert = await canvas.findByRole('alert')
    expect(alert.textContent).not.toBe('')
    expect(email).toHaveAttribute('aria-invalid', 'true')
    // Not held: pressing again checks again, and the focus comes back to the email
    expect(add).toBeEnabled()
    add.focus()
    await userEvent.click(add)
    await waitFor(() => expect(document.activeElement).toBe(email))
    expect(sent).toBe(0)
  },
}

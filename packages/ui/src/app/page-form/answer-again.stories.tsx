import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { AnswerAgain, Answered, Form, Input, Link, Page, Row, compileReadPlan, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// Add user: once added, "Back to the app" and "Add another user" sit side by side, and the second starts the form
// again, its input empty.

const meta = { title: 'Page form/Starting again beside the links', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const addUser = page(
  'add-user',
  Page({
    title: 'Add user',
    children: Form({
      submit: 'Add user',
      call: 'add-user',
      body: { email: '{{@form.email}}' },
      children: [
        Input({ name: 'email', label: 'Email', type: 'email', required: true }),
        Answered({ title: 'They are now a user', children: Row({ className: 'items-center gap-3', children: [Link({ to: { kind: 'home' }, children: 'Back to the app' }), AnswerAgain({ label: 'Add another user' })] }) }),
      ],
    }),
  }),
).toModel()

const Users = () => {
  const [client] = useState(() => {
    window.history.replaceState(null, '', '/add-user')
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...addUser, reads: compileReadPlan(addUser.tree, { models: {} }).plan }] }).client
    const invoke = async (_name: string, options?: { body?: unknown }) => ({ email: (options?.body as { email: string }).email })
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "An Answered's button to start again sits beside its links (checks)",
  render: () => <Users />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Email' }), 'ana@example.com')
    await userEvent.click(canvas.getByRole('button', { name: 'Add user' }))
    expect(await canvas.findByRole('heading', { name: 'They are now a user' })).toBeVisible()
    const back = canvas.getByRole('link', { name: 'Back to the app' })
    const again = canvas.getByRole('button', { name: 'Add another user' })
    // One row: the button beside the link, on its line
    expect(again.parentElement).toBe(back.closest('p')!.parentElement)
    expect(Math.abs(again.getBoundingClientRect().top + again.offsetHeight / 2 - (back.getBoundingClientRect().top + back.offsetHeight / 2))).toBeLessThan(4)
    await userEvent.click(again)
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Email' })).toHaveValue(''))
    expect(canvas.queryByText('Back to the app')).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: "An Answered's button to start again on a phone", tags: ['play', 'phone'] }

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { ChoiceButton, Form, Input, page, Page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Sending by the keyboard beside choices', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A review: a comment, a choice of Reject or Approve, and the form's own button, which sends the comment alone
const review = page(
  'review',
  Page({
    title: 'Review',
    children: Form({
      submit: 'Send the comment',
      call: 'review',
      body: { comment: '{{@form.comment}}', decision: '{{@form.decision}}' },
      children: [Input({ name: 'comment', label: 'Comment', type: 'multiline' }), ChoiceButton({ name: 'decision', value: 'reject', label: 'Reject' }), ChoiceButton({ name: 'decision', value: 'approve', label: 'Approve' })],
    }),
  }),
)

const sent: unknown[] = []
const Lab = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], pages: [review.toModel()], rows: {} }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'review') sent.push(options?.body)
      return {}
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/review" />
    </div>
  )
}

/** Ctrl or Cmd with Enter in the comment presses the form's own button, never the first choice. */
export const ShortcutChecks: StoryObj = {
  name: 'Ctrl+Enter sends with the form\'s own button, not a choice (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab />,
  play: async ({ canvasElement }) => {
    sent.length = 0
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Comment' }), 'Looks fine to me')
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ comment: 'Looks fine to me' })
    expect((sent[0] as { decision?: unknown }).decision).not.toBe('reject')
  },
}

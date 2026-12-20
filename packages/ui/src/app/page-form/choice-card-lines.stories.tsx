import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Page, Select, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Choice cards of several lines', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The production step of a plan change: each card its name, a muted line and the hosts it gives, the chosen one ringed
const production = page(
  'production',
  Page({
    title: 'Production',
    children: Form({
      submit: 'Continue',
      call: 'choose-production',
      children: Select({
        name: 'production',
        label: 'Production',
        cards: 'ring',
        defaultValue: 'own',
        choices: [
          { id: 'own', name: 'Its own production', description: 'A copy apart from the preview.', details: ['shop.example.com', 'shop-api.example.com'] },
          { id: 'shared', name: 'Shared with the preview', description: 'One copy for both.', details: ['preview.example.com'] },
        ],
      }),
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [production.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/production" />
    </div>
  )
}

export const Lines: StoryObj = {
  name: 'Its lines, and a ring on the chosen card (checks)',
  render: () => <Lab />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const own = await canvas.findByRole('radio', { name: /Its own production/ })
    expect(canvas.getByText('shop.example.com')).toBeVisible()
    expect(canvas.getByText('shop-api.example.com')).toBeVisible()
    expect(own.closest('label')).toHaveClass('ring-2')
    const shared = canvas.getByRole('radio', { name: /Shared with the preview/ })
    await userEvent.click(shared)
    await waitFor(() => expect(shared.closest('label')).toHaveClass('ring-2'))
    expect(own.closest('label')).not.toHaveClass('ring-2')
  },
}

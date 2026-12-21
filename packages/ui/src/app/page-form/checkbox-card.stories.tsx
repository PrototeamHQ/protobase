import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, Page, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Boxes to tick as cards', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A new auth key's Reusable and Pre-approved, each a bordered card whose help ticks it too
const newKey = page(
  'new-key',
  Page({
    title: 'New auth key',
    children: Form({
      submit: 'Make key',
      call: 'make-key',
      children: [
        Input({ name: 'reusable', type: 'checkbox', look: 'card', label: 'Reusable', help: 'Several devices may join with it.' }),
        Input({ name: 'preapproved', type: 'checkbox', look: 'card', label: 'Pre-approved', help: 'Devices that join need no approval.' }),
      ],
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [newKey.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/new-key" />
    </div>
  )
}

export const Cards: StoryObj = {
  name: 'Its help beside the box ticks it (checks)',
  render: () => <Lab />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const reusable = await canvas.findByRole('checkbox', { name: /Reusable/ })
    expect(reusable).not.toBeChecked()
    await userEvent.click(canvas.getByText('Several devices may join with it.'))
    expect(reusable).toBeChecked()
    expect(reusable.closest('label')).toHaveClass('rounded-lg', 'border')
    expect(canvas.getByRole('checkbox', { name: /Pre-approved/ })).not.toBeChecked()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, page, Page, Segmented } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A value held by the form', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A service's port, held at the web's own while a web protocol is chosen, and the one typed for anything else
const service = page(
  'service',
  Page({
    title: 'Add a service',
    children: Form({
      submit: 'Add',
      call: 'add-service',
      children: [
        Segmented({ name: 'protocol', label: 'Protocol', choices: [{ id: 'http', name: 'HTTP' }, { id: 'https', name: 'HTTPS' }, { id: 'other', name: 'Other' }], defaultValue: 'other' }),
        Input({ name: 'port', label: 'Port', value: [{ when: '@form.protocol = "http"', text: '80' }, { when: '@form.protocol = "https"', text: '443' }] }),
      ],
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [service.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/service" workspace="Ana's lab" />
    </div>
  )
}

/** The port typed comes back once no protocol holds it, though the held port changed on the way. */
export const HeldChecks: StoryObj = {
  name: 'What was typed comes back after the held value changed (checks)',
  tags: ['play', '!dev'],
  render: () => <Lab />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const port = await canvas.findByRole('textbox', { name: 'Port' })
    await userEvent.type(port, '8080')
    await userEvent.click(canvas.getByRole('button', { name: 'HTTP' }))
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Port' })).toHaveValue('80'))
    await userEvent.click(canvas.getByRole('button', { name: 'HTTPS' }))
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Port' })).toHaveValue('443'))
    await userEvent.click(canvas.getByRole('button', { name: 'Other' }))
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Port' })).toHaveValue('8080'))
  },
}

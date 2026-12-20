import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, Input, page, Page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/An input with fixed text after it', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// An app's address: what is typed, then the domain it sits under, which is shown and never sent
const address = page(
  'address',
  Page({ title: 'Address', children: Form({ submit: 'Save', call: 'set-address', body: { name: '{{@form.name}}' }, children: Input({ name: 'name', label: 'Address', suffix: '.lab.example', defaultValue: 'shop' }) }) }),
)

let sent: unknown

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [address.toModel()], rows: {} })
    const invoke = async (_name: string, options?: InvokeOptions) => {
      sent = options?.body
      return {}
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/address" />
    </div>
  )
}

export const Suffix: StoryObj = {
  name: 'Shown after what is typed, never sent (checks)',
  render: () => <Lab />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    sent = undefined
    const canvas = within(canvasElement)
    const box = await canvas.findByRole('textbox', { name: 'Address' })
    expect(box.parentElement).toHaveTextContent('.lab.example')
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toEqual({ name: 'shop' }))
  },
}

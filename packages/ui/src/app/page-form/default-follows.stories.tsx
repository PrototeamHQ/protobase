import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, Page, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Page form/A default that follows another input', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// New app: the repository is named after the app as the name is typed, until the person names it themself
const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      children: [Input({ name: 'name', label: 'Name' }), Input({ name: 'repo', label: 'Repository name', defaultValue: 'protobase-{{@form.name}}', transform: 'lowercase' })],
    }),
  }),
)

const Console = () => {
  const [client] = useState(() => fakeApi({ resources: [], pages: [newApp.toModel()], rows: {} }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/new-app" />
    </div>
  )
}

export const Follows: StoryObj = {
  name: 'Follows what it reads until it is typed in (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const name = await canvas.findByRole('textbox', { name: 'Name' })
    const repo = canvas.getByRole('textbox', { name: 'Repository name' })
    await userEvent.type(name, 'shop')
    await waitFor(() => expect(repo).toHaveValue('protobase-shop'))
    await userEvent.type(name, 'x')
    await waitFor(() => expect(repo).toHaveValue('protobase-shopx'))
    await userEvent.clear(repo)
    await userEvent.type(repo, 'mine')
    await userEvent.type(name, 'y')
    await waitFor(() => expect(repo).toHaveValue('mine'))
  },
}

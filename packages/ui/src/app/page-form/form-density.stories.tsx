import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, Link, Page, Select, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A compact form', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Network login in the console's compact size: its fields, its radio cards and its buttons
const login = page(
  'network-login',
  Page({
    title: 'Add a device',
    children: Form({
      submit: 'Add device',
      call: 'add-device',
      density: 'compact',
      className: 'max-w-md',
      beside: Link({ to: { kind: 'page', page: 'network-login' }, children: 'Cancel' }),
      children: [
        Input({ name: 'name', label: 'Name', help: 'What the device is called.' }),
        Input({ name: 'note', label: 'Note' }),
        Select({ name: 'workspace', label: 'Workspace', cards: 'radio', choices: [{ id: 'lab', name: 'Lab', description: 'Joins at once.' }, { id: 'acme', name: 'Acme', description: 'Waits for approval.' }] }),
      ],
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [login.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/network-login" />
    </div>
  )
}

const px = (element: Element, property: string) => Number.parseFloat(getComputedStyle(element).getPropertyValue(property))

export const Compact: StoryObj = {
  name: 'Smaller fields and cards, closer together (checks)',
  render: () => <Lab />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const name = await canvas.findByRole('textbox', { name: 'Name' })
    await waitFor(() => expect(name).toBeVisible())
    expect(px(canvas.getByText('Name', { selector: 'label' }), 'font-size')).toBe(13)
    expect(px(name, 'font-size')).toBe(13)
    expect(px(canvas.getByText('What the device is called.'), 'font-size')).toBe(11)
    const radio = canvas.getByRole('radio', { name: /Lab/ })
    expect(px(radio, 'width')).toBe(13)
    const [lab, acme] = canvas.getAllByRole('radio').map((input) => input.closest('label')!)
    expect(acme!.getBoundingClientRect().top - lab!.getBoundingClientRect().bottom).toBe(8)
    // 12px between its fields, though the form takes classes of its own
    const nameBottom = canvas.getByText('What the device is called.').getBoundingClientRect().bottom
    const noteTop = canvas.getByText('Note', { selector: 'label' }).getBoundingClientRect().top
    expect(Math.round(noteTop - nameBottom)).toBe(12)
    const save = canvas.getByRole('button', { name: 'Add device' })
    expect(canvas.getByRole('link', { name: 'Cancel' }).getBoundingClientRect().left - save.getBoundingClientRect().right).toBe(8)
  },
}

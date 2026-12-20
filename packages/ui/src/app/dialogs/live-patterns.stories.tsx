import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Dialog, Input, Page, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/An address checked as it is typed', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Change address: its help line becomes its first problem as the address is typed, worked out on it trimmed and
// lowercased, and Save waits until none holds
const settings = page('settings', Page({ title: 'App', children: Action({ name: 'change_address' }) }), {
  actions: (a) => [a.flow('change_address', { label: 'Change address', steps: [{ dialog: 'address' }, { call: 'set-address', body: { address: '{{@form.address}}' } }] })],
}).toModel()

const tree = dialog(
  'address',
  Dialog({
    title: 'Change address',
    submit: [{ text: 'Save' }],
    submitDisabled: 'NOT @form.valid',
    children: Input({
      name: 'address',
      label: 'Address',
      required: true,
      live: true,
      requiredText: 'Choose an address',
      checkAs: 'trimmed-lowercase',
      help: 'Where the app is reached',
      patterns: [
        { match: '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$', text: 'Use lowercase letters, digits and hyphens, starting and ending with a letter or digit, at most 63 characters' },
        { match: '^(?!.*--)', text: 'Use one hyphen at a time' },
      ],
    }),
  }),
).toModel().tree
const dialogs: DialogModel[] = [{ name: 'address', tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }]

const Settings = () => {
  const [client] = useState(() => fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...settings, reads: compileReadPlan(settings.tree, { models: {} }).plan }], dialogs }).client)
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/settings" />
    </div>
  )
}

export const Live: StoryObj = {
  name: 'Its first problem shows as it is typed, and Save waits (checks)',
  render: () => <Settings />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Change address' }))
    const body = within(await within(document.body).findByRole('dialog', { name: 'Change address' }))
    const save = body.getByRole('button', { name: 'Save' })
    expect(await body.findByText('Choose an address')).toBeVisible()
    await waitFor(() => expect(save).toBeDisabled())
    const address = body.getByRole('textbox', { name: /Address/ })
    await userEvent.type(address, 'my--shop')
    expect(await body.findByText('Use one hyphen at a time')).toBeVisible()
    await userEvent.clear(address)
    await userEvent.type(address, 'My Shop')
    expect(await body.findByText(/Use lowercase letters, digits and hyphens/)).toBeVisible()
    await userEvent.clear(address)
    await userEvent.type(address, ' My-Shop ')
    await waitFor(() => expect(save).toBeEnabled())
    expect(body.getByText('Where the app is reached')).toBeVisible()
  },
}

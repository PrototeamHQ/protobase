import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, page, Page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form rename that must change', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A device's name on the network, its box named Name to a screen reader with no label shown: small letters as it is
// typed, a valid name, and Save held until it is one and new
const rename = page(
  'rename',
  Page({
    title: 'Rename device',
    children: Form({
      submit: 'Save',
      call: 'rename',
      submitDisabled: 'NOT @form.valid',
      children: Input({ name: 'name', label: 'Name', labelHidden: true, defaultValue: 'mac-mini', required: true, transform: 'lowercase', pattern: '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$', patternText: 'Use small letters, digits and -, not at the ends', changed: true }),
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [rename.toModel()], rows: {} })
    return { ...base, client: { ...base.client, invoke: async () => ({}) } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/rename" workspace="Ana's lab" />
    </div>
  )
}

export const Rename: StoryObj = { name: 'A new valid name, in small letters', render: () => <Lab /> }

export const RenameChecks: StoryObj = {
  ...Rename,
  name: 'A new valid name, in small letters (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const box = await canvas.findByRole('textbox', { name: 'Name' })
    // Named, yet drawn with no label of its own
    expect(canvas.getByText('Name', { selector: 'label' })).toHaveClass('sr-only')
    const save = canvas.getByRole('button', { name: 'Save' })
    // Held while the name is as it was
    expect(save).toBeDisabled()
    await userEvent.type(box, '-Two')
    expect(box).toHaveValue('mac-mini-two')
    await waitFor(() => expect(save).toBeEnabled())
    await userEvent.type(box, '-')
    await waitFor(() => expect(save).toBeDisabled())
    await userEvent.clear(box)
    await userEvent.type(box, 'mac-mini')
    await waitFor(() => expect(save).toBeDisabled())
  },
}

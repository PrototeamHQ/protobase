import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Answered, Form, Page, Select, Text, page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form read out as it answers', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Adding a device to a workspace: the workspace a fieldset of radio cards named by its legend, and the answer read out
// as it replaces the form
const addDevice = page(
  'add-device',
  Page({
    title: 'Add device',
    children: Form({
      submit: 'Add device',
      call: 'add_device',
      announce: true,
      children: [
        Select({ name: 'workspace', label: 'Workspace', legend: true, cards: 'radio', required: true, choices: [{ id: 'acme', name: 'Acme Analytics', description: 'Joins at once.' }, { id: 'lab', name: 'Lab', description: 'Asks its owner first.' }] }),
        Answered({ title: 'Added', children: Text({ children: 'The device is in {{@data.answer.workspace}}.' }) }),
      ],
    }),
  }),
)

const Devices = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], pages: [addDevice.toModel()], rows: {} }).client
    return { ...base, invoke: async () => ({ workspace: 'Acme Analytics' }) } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/add-device" />
    </div>
  )
}

export const Announced: StoryObj = {
  name: 'Its choice is a group named by its legend, and its answer is read out as it replaces the form (checks)',
  render: () => <Devices />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // A fieldset, which a screen reader calls a group, named by its legend, and no radio group
    const group = await canvas.findByRole('group', { name: 'Workspace' })
    expect(group.tagName).toBe('FIELDSET')
    expect(canvas.queryByRole('radiogroup')).toBeNull()
    await userEvent.click(within(group).getByRole('radio', { name: /Acme Analytics/ }))
    // The live region stands around the form before it answers, so the answer that replaces it is read out
    const region = canvasElement.querySelector('[aria-live="polite"]')!
    expect(region).toContainElement(canvas.getByRole('button', { name: 'Add device' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Add device' }))
    await waitFor(() => expect(within(region as HTMLElement).getByText('The device is in Acme Analytics.')).toBeVisible())
  },
}

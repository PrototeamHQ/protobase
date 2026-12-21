import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CopyButton, Page, Text, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/A copy button named longer than it reads', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A message to send a teammate, its Copy a ghost button that a screen reader calls Copy the message
const share = page('share', Page({ title: 'Share', children: [Text({ children: 'Join the workspace at https://lab.example/join' }), CopyButton({ value: 'Join the workspace at https://lab.example/join', label: 'Copy', name: 'Copy the message', variant: 'ghost' }), Text({ children: 'API_KEY=pk_live_7' }), CopyButton({ value: 'API_KEY=pk_live_7', name: 'Copy the key', copied: 'Copied', refused: 'Select it to copy' })] }))

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [share.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/share" />
    </div>
  )
}

export const Named: StoryObj = {
  name: 'Reads Copy, named Copy the message (checks)',
  render: () => <Lab />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Copy the message' })
    expect(button).toHaveTextContent('Copy')
    expect(button).not.toHaveTextContent('the message')
    expect(button.className).toContain('text-muted-foreground')
  },
}

// The browser's clipboard, made to take or refuse what a button copies
const clipboard = (write: () => Promise<void>) => Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })

export const Words: StoryObj = {
  name: 'Says Copied in its own words, keeps its name, and asks to select the value when refused (checks)',
  render: () => <Lab />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Copy the key' })
    clipboard(() => Promise.resolve())
    await userEvent.click(button)
    await waitFor(() => expect(button).toHaveTextContent('Copied'))
    // A screen reader still calls it by its name once it copied
    expect(canvas.getByRole('button', { name: 'Copy the key' })).toBe(button)
    clipboard(() => Promise.reject(new DOMException('Refused', 'NotAllowedError')))
    await userEvent.click(button)
    await waitFor(() => expect(button).toHaveTextContent('Select it to copy'))
    // Its own words stand in for the value to select, which sits beside it already
    expect(canvas.queryByRole('alert')).toBeNull()
  },
}

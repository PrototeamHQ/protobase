import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Link, Page, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// An app's Open link records that the app opened, and goes to the address the server answers; when the server
// refuses, it goes where it leads by itself, the app's sign-in

const meta = { title: 'Composed pages/A link with a call on the side', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const home = page('home', Page({ title: 'Shop', children: Link({ to: { kind: 'page', page: 'sign-in' }, via: { function: 'open-app', body: { app: 'shop' } }, variant: 'primary', children: 'Open shop' }) }))
const signIn = page('sign-in', Page({ title: 'Sign in to shop', children: Text({ children: 'Sign in to open shop.' }) }))

/** What each call was sent, in order. */
const calls: Array<{ name: string; body: unknown }> = []

const Console = () => {
  const [client] = useState(() => {
    calls.length = 0
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [home.toModel(), signIn.toModel()], rows: { notes: [] } }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      calls.push({ name, body: options?.body })
      throw new Error('Central did not answer')
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/home" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'Its call goes first, then, refused, the link goes where it leads (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const open = await canvas.findByRole('link', { name: 'Open shop' })
    // A real link, which a new tab or a copy follows by itself
    expect(open).toHaveAttribute('href', '/sign-in')
    await userEvent.click(open)
    await waitFor(() => expect(calls).toEqual([{ name: 'open-app', body: { app: 'shop' } }]))
    expect(await canvas.findByText('Sign in to open shop.')).toBeVisible()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { FunctionData, Page, Show, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A page that reads its address without drawing it: "Add a user" opened as /add-user?app=7&login=<token> asks the
// platform about app 7 with the sign-in token, which never shows on the page.

const meta = { title: 'Composed pages/Address parameters the page reads', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const addUser = page(
  'add-user',
  Page({
    title: 'Add a user',
    params: ['app', 'login'],
    children: [
      FunctionData({ name: 'app', function: 'app-of', query: { app: '{{@params.app}}', login: '{{@params.login}}' }, children: Text({ children: 'Adding a user to {{name}}' }) }),
      Show({ when: "@params.app = '7'", children: Text({ children: 'This is the app you opened.' }) }),
    ],
  }),
)

/** What the page asked the platform. */
const asked: Array<Record<string, string> | undefined> = []

const Console = () => {
  const [client] = useState(() => {
    asked.length = 0
    const base = fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [addUser.toModel()], rows: { notes: [] } }).client
    const invoke = async (_name: string, options?: InvokeOptions) => {
      asked.push(options?.query)
      return { name: 'shop' }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/add-user?app=7&login=signin-token-123" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'A page reads its address without drawing it (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The page shows once its reads have answered
    await waitFor(() => expect(canvas.getByText('Adding a user to shop')).toBeVisible())
    expect(canvas.getByText('This is the app you opened.')).toBeVisible()
    expect(asked[0]).toEqual({ app: '7', login: 'signin-token-123' })
    expect(canvasElement.textContent).not.toContain('signin-token-123')
  },
}

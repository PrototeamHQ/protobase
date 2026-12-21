import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Connect, Form, Input, Page, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { formPlace, stashAnswers } from './stashed-answers'

// Where the page's one form sits, as its stash knows it: its place, what it calls and who is signed in
const place = formPlace({ at: '/children/0', form: 'create-app', user: 'story' })

// A New app form that connects a code host: the browser blocked the popup, so the page left for the host's install page
// with its answers kept in the tab; back from it, the form holds them again, and the address holds only what the host added

const meta = { title: 'Page form/Back from another site', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id)

const newApp = page(
  'new-app',
  Page({
    title: 'New app',
    children: Form({
      submit: 'Create',
      call: 'create-app',
      children: [
        Input({ name: 'name', label: 'Name', required: true }),
        Input({ name: 'token', label: 'Deploy token', type: 'secret' }),
        Connect({ name: 'code_host', function: 'install-url', label: 'Connect the code host', children: Text({ children: 'Installed as {{installation_id}}' }) }),
      ],
    }),
  }),
)

const Console = () => {
  const [client] = useState(() => {
    // In the browser's own history, so the address it leaves can be checked
    window.history.replaceState(null, '', '/new-app?plan=team&code_host=connected&installation_id=42')
    // What the page kept as it left for the install page: its answers, but no secret
    stashAnswers('/new-app', place, { name: 'Shop' })
    return fakeApi({ resources: [notes.toModel()], views: [view<typeof notes>('notes').toModel()], pages: [newApp.toModel()], rows: { notes: [] } }).client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'Back from the install page, the form holds its answers again (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The page shows once its reads have answered
    await waitFor(() => expect(canvas.getByText('Installed as 42')).toBeVisible())
    expect(canvas.getByRole('textbox', { name: 'Name' })).toHaveValue('Shop')
    // Taken back once: a reload starts afresh
    expect(sessionStorage.getItem(`protobase:form-answers:/new-app#${place}`)).toBeNull()
    // The mark and what the site added after it leave the address, the page's own parameter stays
    await waitFor(() => expect(window.location.search).toBe('?plan=team'))
    window.history.replaceState(null, '', '/')
  },
}

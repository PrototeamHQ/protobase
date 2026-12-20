import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Page, SelectInput, Text, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Select the page holds alone', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// The plans page shows one of the person's apps at a time, picked without the address, which stays the page's own
const plans = page(
  'plans',
  Page({
    title: 'Plans',
    children: [
      SelectInput({ source: 'app', label: 'App', local: true, defaultValue: 'shop', choices: [{ id: 'shop', name: 'Shop' }, { id: 'portal', name: 'Portal' }] }),
      Text({ children: 'Plans for {{@params.app}}' }),
    ],
  }),
)

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: [plans.toModel()], rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/plans" />
    </div>
  )
}

export const Local: StoryObj = { name: 'An app picked without the address', render: () => <Lab /> }

export const LocalChecks: StoryObj = {
  ...Local,
  name: 'An app picked without the address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Plans for shop')).toBeVisible())
    await userEvent.click(canvas.getByRole('button', { name: 'App: Shop' }))
    const portal = await within(document.body).findByRole('menuitemradio', { name: 'Portal' })
    // A choice, not a link to the page with it in its address
    expect(portal.closest('a')).toBeNull()
    await userEvent.click(portal)
    await waitFor(() => expect(canvas.getByText('Plans for portal')).toBeVisible())
  },
}

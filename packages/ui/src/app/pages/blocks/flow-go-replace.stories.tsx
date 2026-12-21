import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Page, Show, Text, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Flow that writes the page address', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Starting a promotion puts its id into the page's own address, in place, so a reload keeps following it
const promote = page(
  'promote',
  Page({
    title: 'Promote',
    params: ['promotion'],
    children: [
      Show({ when: 'NOT @params.promotion:*', children: Action({ name: 'start' }) }),
      Show({ when: '@params.promotion:*', children: Text({ children: 'Following promotion {{@params.promotion}}' }) }),
    ],
  }),
  { actions: (a) => [a.flow('start', { label: 'Start promotion', steps: [{ call: 'start-promotion', name: 'start' }, { go: { kind: 'page', page: 'promote', params: { promotion: '{{@data.start.id}}' } }, replace: true }] })] },
)

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [promote.toModel()], rows: {} })
    return { ...base, client: { ...base.client, invoke: async () => ({ id: 'p-42' }) } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/promote" />
    </div>
  )
}

export const InPlace: StoryObj = { name: 'Its id written into the address', render: () => <Lab /> }

export const InPlaceChecks: StoryObj = {
  ...InPlace,
  name: 'Its id written into the address (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Start promotion' }))
    expect(await canvas.findByText('Following promotion p-42')).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Start promotion' })).toBeNull()
  },
}

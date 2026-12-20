import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Link, Page, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Link that loads in full', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Leaving a promotion for good: Back to the app loads its page in full, a new visit, rather than in place
const pages = [
  page('promote', Page({ title: 'Promote', children: [Link({ to: { kind: 'page', page: 'apps' }, reload: true, variant: 'secondary', children: 'Back to the app' }), Link({ to: { kind: 'page', page: 'apps' }, children: 'In place' })] })),
  page('apps', Page({ title: 'Apps', children: [] })),
]

const Lab = () => {
  const [api] = useState(() => fakeApi({ resources: [], pages: pages.map((entry) => entry.toModel()), rows: {} }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/promote" />
    </div>
  )
}

export const FullLoad: StoryObj = { name: 'Back to the app, loaded in full', render: () => <Lab /> }

export const FullLoadChecks: StoryObj = {
  ...FullLoad,
  name: 'Back to the app, loaded in full (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const back = await canvas.findByRole('link', { name: 'Back to the app' })
    // A real link to the page, which the router leaves to the browser, so it loads in full
    expect(back).toHaveAttribute('href', '/apps')
    expect(back).toHaveAttribute('data-full-load')
    expect(canvas.getByRole('link', { name: 'In place' })).not.toHaveAttribute('data-full-load')
  },
}

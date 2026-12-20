import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Link, Page, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

// A page's Cancel leads to the app's root, which opens the first page the reader may see, whatever their roles give
// them, rather than one page named for all.

const meta = { title: 'Composed pages/A link to the app itself', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

// The install page is reached by its own address, not the sidebar, so the root opens the reader's first list
const install = page('install', Page({ title: 'Install the app', children: [Text({ children: 'Pick where it goes.' }), Link({ to: { kind: 'home' }, children: 'Cancel' })] }), { nav: { hidden: true } }).toModel()

const Install = () => {
  const [client] = useState(() => {
    window.history.replaceState(null, '', '/install')
    return fakeApi({ resources: objectiveResources, views: objectiveViews, rows: objectiveRows, pages: [{ ...install, reads: compileReadPlan(install.tree, { models: {} }).plan }] }).client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A link to the app's root opens the reader's first page (checks)",
  render: () => <Install />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const cancel = await canvas.findByRole('link', { name: 'Cancel' })
    // A real link to the root, which the app opens without loading the page again
    expect(cancel.getAttribute('href')).toBe('/')
    await userEvent.click(cancel)
    await waitFor(() => expect(canvas.queryByRole('heading', { name: 'Install the app' })).toBeNull())
    expect(await canvas.findByRole('heading', { name: 'Objectives', level: 1 })).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: "A link to the app's root on a phone", tags: ['play', 'phone'] }

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Page, Text, compileReadPlan, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A failed step's output as it was printed: its spaces and lines kept in a code font, with no Copy button

const meta = { title: 'Composed pages/Preformatted text', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const output = 'npm ERR! code ERESOLVE\n  While resolving: shop@1.0.0\n  Found: react@19.1.0'
const build = page('build', Page({ title: 'Build', children: [Text({ children: 'The install step failed:' }), Text({ as: 'pre', children: output })] })).toModel()

const Build = () => {
  const [client] = useState(() => fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...build, reads: compileReadPlan(build.tree, { models: {} }).plan }] }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/build" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'Output kept as it was printed, with no Copy (checks)',
  render: () => <Build />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const pre = await canvas.findByText((_, element) => element?.tagName === 'PRE')
    expect(pre.textContent).toBe(output)
    expect(getComputedStyle(pre).whiteSpace).toBe('pre-wrap')
    expect(canvas.queryByRole('button', { name: /copy/i })).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'Preformatted text on a phone', tags: ['play', 'phone'] }

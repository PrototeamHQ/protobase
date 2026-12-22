import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Row, Show, Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../testing/objectives-domain'

// A shell tree that draws nothing, such as a top bar's Row of notices none of which applies, takes no gap in the bar,
// and a banner whose trees draw nothing shows no strip

const meta = { title: 'App shell/A shell tree that draws nothing', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })
const notices = (probe: string) => Row({ className: `gap-2 ${probe}`, children: [Show({ when: '@session.guest = true', children: Text({ children: 'Test payments' }) }), Show({ when: '@session.guest = true', children: Text({ children: 'Upgrade' }) })] })
const shell: MetaShell = {
  topBar: [planned(Text({ as: 'span', children: 'Test mode' }))],
  topBarEnd: [planned(notices('empty-end'))],
  banner: [planned(notices('empty-banner'))],
}

const Shell = () => {
  const [client] = useState(() => fakeApi({ resources: objectiveResources, views: objectiveViews, rows: objectiveRows, shell }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives"/>
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'An empty shell tree takes no gap, and an empty banner no strip (checks)',
  render: () => <Shell />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Test mode')
    const end = canvasElement.querySelector('.empty-end')
    expect(end).not.toBeNull()
    expect(getComputedStyle(end!).display).toBe('none')
    // The tree's own place in the bar takes no gap either
    expect(getComputedStyle(end!.parentElement!).display).toBe('contents')
    const banner = canvasElement.querySelector('.empty-banner')!.closest('[role="region"]')!
    expect(getComputedStyle(banner).display).toBe('none')
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'An empty shell tree takes no gap on a phone', tags: ['play', 'phone'] }

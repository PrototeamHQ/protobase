import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { InternalClientProvider } from '../src/internal/internal-client'
import { App } from '../src/app'
import { fakeApi } from '../src/app/testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../src/app/testing/objectives-domain'

// The shell's top bar, the bundled client's top-bar action, and an item the shell keeps last after both, such as
// Connect AI after an Upgrade

const meta = { title: 'Internal/Bundled client in the top bar', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })
const shell: MetaShell = { topBar: [planned(Text({ as: 'span', children: 'Test mode' }))], topBarEnd: [planned(Text({ as: 'span', children: 'Connect AI' }))] }

const Shell = () => {
  const [client] = useState(() => fakeApi({ resources: objectiveResources, views: objectiveViews, rows: objectiveRows, shell }).client)
  return (
    <div className="h-screen">
      <InternalClientProvider value={{ shellActions: () => <button type="button">Upgrade</button> }}>
        <App client={client} auth={session} initialUrl="/objectives" />
      </InternalClientProvider>
    </div>
  )
}

export const Checks: StoryObj = {
  name: "The shell's end tree sits after the bundled client's top-bar action (checks)",
  render: () => <Shell />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const last = await canvas.findByText('Connect AI')
    const upgrade = canvas.getByRole('button', { name: 'Upgrade' })
    const first = canvas.getByText('Test mode')
    expect(first.compareDocumentPosition(upgrade) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(upgrade.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

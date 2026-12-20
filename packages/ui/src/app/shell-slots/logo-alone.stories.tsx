import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Link, Menu, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// A chat app's item that is its wordmark alone, its name there for screen readers

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })
const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })
const wordmark = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 16"><rect width="64" height="16" fill="#d97757"/></svg>')}`

const shell: MetaShell = { topBar: [planned(Menu({ label: 'Connect AI', children: [Link({ href: 'https://chat.example/new', logo: wordmark, logoAlone: true, children: 'Chat' })] }))] }

const ShellApp = () => {
  const [client] = useState(() => fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, reader: { id: 'story', roles: ['admin'] } }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Logo alone', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

export const Wordmark: StoryObj = { name: 'A wordmark for an item', render: () => <ShellApp /> }

export const WordmarkChecks: StoryObj = {
  ...Wordmark,
  name: 'A wordmark for an item (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect AI' }))
    // Named for screen readers, shown as its wordmark alone, as wide as it is
    const item = await within(document.body).findByRole('menuitem', { name: 'Chat' })
    const mark = item.querySelector('img')!
    expect(mark.getBoundingClientRect().width).toBeGreaterThan(mark.getBoundingClientRect().height * 2)
    expect(within(item).getByText('Chat')).toHaveClass('sr-only')
  },
}

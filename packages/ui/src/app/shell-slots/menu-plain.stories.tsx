import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Link, Menu, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// Connect AI: a menu button with no chevron, whose short menu opens beside it on a phone too, not as a sheet

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })
const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })
const wordmark = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 16"><rect width="64" height="16" fill="#d97757"/></svg>')}`

const shell: MetaShell = { topBar: [planned(Menu({ label: 'Connect AI', chevron: false, sheet: false, children: [Link({ href: 'https://chat.example/new', logo: wordmark, logoAlone: true, children: 'Chat' })] }))] }

const ShellApp = () => {
  const [client] = useState(() => fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, reader: { id: 'story', roles: ['admin'] } }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Menu with no chevron, beside on a phone', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

export const Plain: StoryObj = {
  name: 'No chevron, and beside its button on a phone (checks)',
  render: () => <ShellApp />,
  tags: ['play', '!dev', 'phone'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = await canvas.findByRole('button', { name: 'Connect AI' })
    expect(button.querySelector('svg')).toBeNull()
    await userEvent.click(button)
    const menu = await within(document.body).findByRole('menu', { name: 'Connect AI' })
    // Beside its button, in no sheet's dialog
    expect(menu.closest('[role="dialog"]')).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: 'Chat' })).toBeVisible()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Link, Menu, MenuDivider, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// A top bar's Connect AI menu in groups: the chat apps, then the editors, then hiding the menu, each group parted by a line

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })
const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })

const shell: MetaShell = {
  topBar: [
    planned(
      Menu({
        label: 'Connect AI',
        children: [
          Link({ href: 'https://chat.example/new', children: 'Chat' }),
          MenuDivider({}),
          Link({ href: 'https://editor.example/mcp', children: 'Editor' }),
          MenuDivider({}),
          Link({ href: 'https://docs.example/hide', children: 'Hide' }),
        ],
      }),
    ),
  ],
}

const ShellApp = () => {
  const [client] = useState(() => fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, reader: { id: 'story', roles: ['admin'] } }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Shell menu in groups', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

export const Groups: StoryObj = { name: 'Groups parted by lines', render: () => <ShellApp /> }

export const GroupsChecks: StoryObj = {
  ...Groups,
  name: 'Groups parted by lines (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect AI' }))
    const menu = await within(document.body).findByRole('menu', { name: 'Connect AI' })
    const rows = [...menu.children].map((row) => row.getAttribute('role') ?? row.textContent)
    expect(rows).toEqual(['none', 'separator', 'none', 'separator', 'none'])
    expect(within(menu).getAllByRole('separator')).toHaveLength(2)
  },
}

export const OnAPhone: StoryObj = { ...GroupsChecks, name: 'On a phone', tags: ['play', 'phone'] }

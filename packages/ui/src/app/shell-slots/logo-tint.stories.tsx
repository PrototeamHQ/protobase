import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Link, Menu, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// A chat app's one-colour mark in the menu, drawn in the text's colour so it reads in dark mode as in light

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })
const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })
const mark = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="black"/></svg>')}`

const shell: MetaShell = { topBar: [planned(Menu({ label: 'Connect AI', children: [Link({ href: 'https://chat.example/new', logo: mark, logoTint: 'text', children: 'Chat' })] }))] }

const ShellApp = () => {
  const [client] = useState(() => fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, reader: { id: 'story', roles: ['admin'] } }).client)
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Logo in the text colour', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

export const Tinted: StoryObj = { name: 'A mark that follows the text colour', render: () => <ShellApp /> }

export const TintedChecks: StoryObj = {
  ...Tinted,
  name: 'A mark that follows the text colour (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect AI' }))
    const item = await within(document.body).findByRole('menuitem', { name: /Chat/ })
    const logo = item.querySelector<HTMLElement>('[data-logo-tint="text"]')!
    expect(logo).not.toBeNull()
    // Its colour is the text's around it, whatever the theme
    expect(getComputedStyle(logo).backgroundColor).toBe(getComputedStyle(logo).color)
  },
}

export const Dark: StoryObj = { ...TintedChecks, name: 'In dark mode', globals: { theme: 'dark' } }

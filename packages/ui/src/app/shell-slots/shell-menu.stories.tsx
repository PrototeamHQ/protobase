import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Action, CopyButton, Dialog, FunctionData, Link, Menu, Text, compileReadPlan, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// A hosting platform's "Connect AI" menu in the top bar: a chat app's link, built from the workspace the shell reads,
// and the shell's own flows, each with its app's logo, one opening the steps to connect an editor, whose install link
// uses the editor's own scheme, which the app declares. The flows the menu places are no buttons of the bar's own.

const session = createStaticSession('story-token', { id: 'story', email: 'ana@example.com', name: 'Ana', role: 'admin' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {}, data: ['workspace'] }).plan })
const dialogOf = (name: string, tree: LayoutNode): DialogModel => ({ name, tree, reads: compileReadPlan(tree, { models: {} }).plan })

const editorSteps = dialogOf(
  'editor_steps',
  Dialog({
    title: 'Connect your editor',
    children: FunctionData({
      name: 'steps',
      function: 'editor-steps',
      children: [Text({ children: Link({ href: '{{install_url}}', logo: '/logos/editor.svg', children: 'Install in the editor' }) }), CopyButton({ value: '{{mcp_url}}', label: 'Copy the MCP server address' })],
    }),
  }),
)

const shell: MetaShell = {
  data: { workspace: { function: 'workspace' } },
  topBar: [
    planned(
      Menu({
        label: 'Connect AI',
        children: [
          Link({ href: 'https://chat.example/new?workspace={{@data.workspace.slug}}', logo: '/logos/chat.svg', children: 'Chat' }),
          Action({ name: 'editor', logo: '/logos/editor.svg' }),
          Action({ name: 'docs', logo: '/logos/docs.svg' }),
        ],
      }),
    ),
  ],
  actions: [
    { name: 'editor', label: 'Editor', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'editor_steps' }] } },
    { name: 'docs', label: 'Read the setup', bulk: false, run: { kind: 'link', href: 'https://docs.example/mcp' } },
    { name: 'use_template', label: 'Use this template', bulk: false, run: { kind: 'link', href: 'https://example.com/templates/sales' } },
  ],
}

const answers: Record<string, unknown> = {
  workspace: { slug: 'veldhuis' },
  'editor-steps': { install_url: 'cursor://anysphere.cursor-deeplink/mcp/install?name=veldhuis', mcp_url: 'https://platform.example/mcp' },
}

const ShellApp = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, dialogs: [editorSteps], reader: { id: 'story', roles: ['admin'] } }).client
    const invoke = async (name: string) => answers[name]
    // The app declares the editor's scheme, so its install link is one
    const meta = async (etag?: string) => {
      const served = await base.meta(etag)
      return served.status === 'modified' ? { ...served, meta: { ...served.meta, linkSchemes: ['cursor'] } } : served
    }
    return { ...base, invoke, meta } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Shell menu', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

/** The menu holds the chat's link, the editor's steps and the setup, each with a logo. */
export const ConnectAi: StoryObj = {
  render: () => <ShellApp />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The bar draws only the action no tree places
    expect(await canvas.findByRole('link', { name: 'Use this template' })).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Editor' })).toBeNull()
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect AI' }))
    const menu = within(await within(document.body).findByRole('menu', { name: 'Connect AI' }))
    const chat = menu.getByRole('menuitem', { name: 'Chat' })
    expect(chat.getAttribute('href')).toBe('https://chat.example/new?workspace=veldhuis')
    expect(chat.querySelector('img')?.getAttribute('src')).toBe('/logos/chat.svg')
    expect(menu.getByRole('menuitem', { name: 'Read the setup' }).getAttribute('href')).toBe('https://docs.example/mcp')
    expect(menu.getByRole('menuitem', { name: 'Editor' }).querySelector('img')?.getAttribute('src')).toBe('/logos/editor.svg')
    await userEvent.click(menu.getByRole('menuitem', { name: 'Editor' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Connect your editor' }))
    expect((await dialog.findByRole('link', { name: 'Install in the editor' })).getAttribute('href')).toBe('cursor://anysphere.cursor-deeplink/mcp/install?name=veldhuis')
  },
}

/** On a phone the menu rises from the bottom as a sheet, its items the same. */
export const ConnectAiOnPhone: StoryObj = {
  ...ConnectAi,
  tags: ['play', 'phone'],
}

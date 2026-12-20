import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { Connect, Dialog, Text, compileReadPlan, type DialogModel, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

// A site connected from a record page's blocks and from a shell flow's dialog, such as an app installed on a code host:
// back from the site, the record page shows what it added; a dialog, which leaving the page would close, asks for its
// popup to be allowed when the browser blocks it.

const meta = { title: 'Create page/Connect anywhere', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const connectTree = Connect({ name: 'code_host', function: 'install-url', label: 'Connect the code host', children: Text({ children: 'Installed as {{installation_id}}' }) })
const views = objectiveViews.map((view) =>
  view.resource === 'objectives' ? { ...view, recordMode: 'read' as const, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, { kind: 'blocks' as const, tree: connectTree as unknown as BlockElementModel, reads: compileReadPlan(connectTree, { models: {}, root: 'objectives' }).plan }] } : view,
)

const dialogTree: LayoutNode = Dialog({ title: 'Connect the code host', children: connectTree })
const connectDialog: DialogModel = { name: 'connect_host', tree: dialogTree, reads: compileReadPlan(dialogTree, { models: {} }).plan }
const shell: MetaShell = { actions: [{ name: 'connect', label: 'Connect', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'connect_host' }] } }] }

/** What the page asked the install function. */
const asked: Array<Record<string, string>> = []

const Objective = ({ path }: { path: string }) => {
  const [client] = useState(() => {
    window.history.replaceState(null, '', path)
    asked.length = 0
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows, shell, dialogs: [connectDialog] }).client
    const invoke = async (name: string, options?: { query?: Record<string, string> }) => {
      asked.push(options?.query ?? {})
      return { url: 'https://code.example/apps/install' }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} />
    </div>
  )
}

/** Back on the record page from the site, which added the installation to the address the page gave it. */
export const BackOnRecordPage: StoryObj = {
  name: 'Back from the site on a record page (checks)',
  render: () => <Objective path="/objectives/1?code_host=connected&installation_id=42" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText('Installed as 42')).toBeVisible()
  },
}

/** In a dialog the popup is the only way, which the browser blocked here, so it asks for it; the page stays as it was. */
export const BlockedInDialog: StoryObj = {
  name: 'A dialog asks for its popup when the browser blocks it (checks)',
  render: () => <Objective path="/objectives/1" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const open = window.open
    window.open = () => null
    try {
      await userEvent.click(await canvas.findByRole('button', { name: 'Connect' }))
      const dialog = within(await within(document.body).findByRole('dialog', { name: 'Connect the code host' }))
      await userEvent.click(dialog.getByRole('button', { name: 'Connect the code host' }))
      expect(await dialog.findByText(/Allow pop-ups for this site/)).toBeVisible()
      expect(asked).toEqual([])
      expect(window.location.pathname).toBe('/objectives/1')
    } finally {
      window.open = open
    }
  },
}

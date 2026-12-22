import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Dialog, Input, Page, Text, compileReadPlan, dialog, page, type DialogModel, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/A flow that goes back', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// Link a repository: Back from the repository to the account, and from a check that stopped on a diverged branch back
// to the repository, each answer kept

const app = page('app', Page({ title: 'App', children: Action({ name: 'link' }) }), {
  actions: (a) => [
    a.flow('link', {
      label: 'Link a repository',
      steps: [
        { dialog: 'account' },
        { dialog: 'repository' },
        { call: 'check-repo', name: 'check', body: { account: '{{@form.account}}', repository: '{{@form.repository}}' } },
        { dialog: 'diverged', when: '@data.check.diverged = true' },
        { call: 'link-repo', body: { account: '{{@form.account}}', repository: '{{@form.repository}}' } },
      ],
    }),
  ],
}).toModel()

const trees = {
  account: dialog('account', Dialog({ title: 'Code host account', submit: [{ text: 'Next' }], children: Input({ name: 'account', label: 'Account' }) })).toModel().tree,
  repository: dialog('repository', Dialog({ title: 'Repository', submit: [{ text: 'Check' }], back: 'Back', children: Input({ name: 'repository', label: 'Repository' }) })).toModel().tree,
  diverged: dialog('diverged', Dialog({ title: 'The branch has diverged', submit: [{ text: 'Link anyway' }], back: 'Pick another repository', backTo: 'repository', children: Text({ children: 'Its history differs from the app’s.' }) })).toModel().tree,
}
const dialogs: DialogModel[] = Object.entries(trees).map(([name, tree]) => ({ name, tree, reads: compileReadPlan(tree as LayoutNode, { models: {} }).plan }))

const calls: Array<{ name: string; body: unknown }> = []

const Console = () => {
  const [client] = useState(() => {
    calls.length = 0
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...app, reads: compileReadPlan(app.tree, { models: {} }).plan }], dialogs }).client
    const invoke = async (name: string, options?: InvokeOptions) => {
      calls.push({ name, body: options?.body })
      if (name === 'check-repo') return { diverged: (options?.body as { repository?: string } | undefined)?.repository === 'shop' }
      return { ok: true }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/app" />
    </div>
  )
}

const shown = async (title: string) => within(await within(document.body).findByRole('dialog', { name: title }))

export const Back: StoryObj = {
  name: 'Back goes to the dialog before, and from a stop to the one it names, each answer kept (checks)',
  render: () => <Console />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Link a repository' }))
    let body = await shown('Code host account')
    expect(body.queryByRole('button', { name: 'Back' })).toBeNull()
    await userEvent.type(body.getByRole('textbox', { name: 'Account' }), 'acme')
    await userEvent.click(body.getByRole('button', { name: 'Next' }))
    body = await shown('Repository')
    await userEvent.type(body.getByRole('textbox', { name: 'Repository' }), 'shop')
    // Back to the account, as it was answered, and forward again to the repository, as it was left
    await userEvent.click(body.getByRole('button', { name: 'Back' }))
    body = await shown('Code host account')
    expect(body.getByRole('textbox', { name: 'Account' })).toHaveValue('acme')
    await userEvent.click(body.getByRole('button', { name: 'Next' }))
    body = await shown('Repository')
    expect(body.getByRole('textbox', { name: 'Repository' })).toHaveValue('shop')
    await userEvent.click(body.getByRole('button', { name: 'Check' }))
    // The check stops on a diverged branch; picking another goes back to the repository, its answer kept
    body = await shown('The branch has diverged')
    await userEvent.click(body.getByRole('button', { name: 'Pick another repository' }))
    body = await shown('Repository')
    const repository = body.getByRole('textbox', { name: 'Repository' })
    expect(repository).toHaveValue('shop')
    await userEvent.clear(repository)
    await userEvent.type(repository, 'site')
    await userEvent.click(body.getByRole('button', { name: 'Check' }))
    await waitFor(() => expect(calls.at(-1)).toEqual({ name: 'link-repo', body: { account: 'acme', repository: 'site' } }))
    expect(calls.map((call) => call.name)).toEqual(['check-repo', 'check-repo', 'link-repo'])
  },
}

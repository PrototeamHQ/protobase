import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createClient, createStaticSession, type MetaShell } from '@protobase/client'
import { Link, Show, Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'
import { salesResources, salesRows, salesViews } from '../pages/guide/sales-domain'

// The app's shell from `/meta`, as a hosting platform's plugin fills it for a guest: a banner on a session fact, a
// top-bar tree of the app's own, and the app's own actions, a link and a flow whose call answers where to go.

const session = createStaticSession('story-token', { id: 'story', email: 'ana@guest.example', name: 'Ana', role: 'admin' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {} }).plan })

const shell: MetaShell = {
  topBar: [planned(Show({ when: '@session.guest = true', children: Text({ children: 'Guest' }) }))],
  banner: [planned(Show({ when: '@session.guest = true', children: [Text({ children: 'This app was built without an account. ' }), Link({ href: 'https://platform.example/guests', children: 'What is a guest app?' })] }))],
  actions: [
    { name: 'use_template', label: 'Use this template', bulk: false, run: { kind: 'link', href: 'https://platform.example/templates/sales' } },
    { name: 'keep_app', label: 'Sign in to keep this app', bulk: false, run: { kind: 'flow', steps: [{ call: 'keep-app', name: 'claim' }, { go: '{{@data.claim.path}}' }] } },
  ],
}

// The keep-app call as the server answers it: here a path of the app, which the flow's go step follows in place
const functions = createClient({ fetch: async () => Response.json({ path: '/orders/4' }) }).invoke

const ShellApp = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: salesResources, views: salesViews, rows: salesRows, shell, reader: { id: 'story', roles: ['admin'], facts: { guest: true } } }).client
    return { ...base, invoke: functions } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/invoices" workspace="Veldhuis Supply" />
    </div>
  )
}

const meta = { title: 'App shell/Shell slots', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

/** The banner and the top bar's tree draw for a guest's session; the link action is a real link that opens in a new tab. */
export const GuestShell: StoryObj = {
  render: () => <ShellApp />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('region', { name: 'Protobase' })).toHaveTextContent('This app was built without an account.')
    expect(canvas.getByText('Guest')).toBeVisible()
    const template = canvas.getByRole('link', { name: 'Use this template' })
    expect(template).toHaveAttribute('href', 'https://platform.example/templates/sales')
    expect(template).toHaveAttribute('target', '_blank')
  },
}

/** The flow runs its call and goes where the answer says, a page of the app. */
export const KeepApp: StoryObj = {
  render: () => <ShellApp />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Sign in to keep this app' }))
    await waitFor(async () => expect(await within(canvasElement).findByRole('heading', { name: 'SO-2044', level: 1 })).toBeVisible())
  },
}

/** On a phone the actions stay in the top bar and the banner across the page below it. */
export const GuestShellOnPhone: StoryObj = {
  ...GuestShell,
  tags: ['play', 'phone'],
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Action, Card, CopyButton, FunctionData, Page, Show, Text, page } from '@protobase/layout'
import { f, l, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Function reads', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// An app's page in a hosting console: its API key and plan come from the platform's functions, live, not from a
// record; Rotate key is a flow whose call makes a new key, after which the page reads the key again, with no reload.

const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const appsView = view<typeof apps>('apps')
  .names({ singular: 'App', plural: 'Apps' })
  .title((r) => r.name)
  .recordMode('read')
  .layout((r) => [
    l.section('App', [r.name]),
    l.blocks(
      Card({
        title: 'API key',
        children: FunctionData({
          name: 'keys',
          function: 'app-keys',
          query: { app: '{{id}}' },
          children: [
            Text({ children: 'Key ending in {{last4}}' }),
            CopyButton({ value: '{{key}}', label: 'Copy the key' }),
            Show({ when: '@data.keys.rotated = true', children: Text({ children: 'Rotated since it was made.' }) }),
            Action({ name: 'rotate_key', variant: 'secondary' }),
          ],
        }),
      }),
    ),
  ])
  .actions((a) => [a.flow('rotate_key', { label: 'Rotate key', steps: [{ call: 'rotate-key', body: { app: '{{id}}' } }] })])

const usage = page('usage', Page({ title: 'Usage', children: FunctionData({ name: 'usage', function: 'workspace-usage', children: Text({ children: '{{apps}} apps on the {{plan}} plan' }) }) }))

const Console = ({ url, failing = false }: { url: string; failing?: boolean }) => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [apps.toModel()], views: [appsView.toModel()], pages: [usage.toModel()], rows: { apps: [{ id: 5, name: 'shop' }] } }).client
    let version = 1
    // One answer per call: the key changes only when the flow's call rotates it
    const calls: Record<string, number> = {}
    const invoke = async (name: string, options?: InvokeOptions) => {
      calls[name] = (calls[name] ?? 0) + 1
      if (name === 'rotate-key') {
        version += 1
        return { ok: true }
      }
      if (name === 'workspace-usage') {
        if (failing) throw new Error('The platform did not answer')
        return { apps: 3, plan: 'Pro' }
      }
      expect(options?.query).toEqual({ app: '5' })
      return { key: `pb_key_000${version}`, last4: `000${version}`, rotated: version > 1 }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl={url} />
    </div>
  )
}

/** The key the function answers, on the record page, with its own action; Rotate key reads it again once it ends. */
export const RotateKey: StoryObj = {
  name: 'Rotate key (checks)',
  render: () => <Console url="/apps/5" />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Key ending in 0001')).toBeVisible()
    expect(canvas.queryByText('Rotated since it was made.')).toBeNull()
    expect(canvas.getByRole('button', { name: 'Copy the key' })).toBeVisible()
    await userEvent.click(canvas.getAllByRole('button', { name: 'Rotate key' })[0]!)
    expect(await canvas.findByText('Key ending in 0002')).toBeVisible()
    expect(await canvas.findByText('Rotated since it was made.')).toBeVisible()
  },
}

/** A composed page reads a function too, and a read that fails says so in its place. */
export const ComposedPage: StoryObj = {
  name: 'On a composed page (checks)',
  render: () => <Console url="/usage" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await waitFor(async () => expect(await within(canvasElement).findByText('3 apps on the Pro plan')).toBeVisible())
  },
}

export const Failing: StoryObj = {
  name: 'A read that fails (checks)',
  render: () => <Console url="/usage" failing />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    await waitFor(async () => expect(await within(canvasElement).findByText('The platform did not answer')).toBeVisible())
  },
}

/** On a phone the key and its buttons stack in the card. */
export const RotateKeyOnPhone: StoryObj = { ...RotateKey, name: 'Rotate key on a phone (checks)', tags: ['play', 'phone'] }

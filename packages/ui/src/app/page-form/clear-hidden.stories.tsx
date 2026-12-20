import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, Input, page, Page, Segmented, Show } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form sends only what shows', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// An NFS server typed, then a local directory picked: the server is no part of what is sent
const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: 'Add',
      call: 'add_pool',
      clearHidden: true,
      children: [
        Segmented({ name: 'type', label: 'Kind', defaultValue: 'dir', choices: [{ id: 'dir', name: 'Local directory' }, { id: 'netfs', name: 'NFS share' }] }),
        Show({ when: "@form.type = 'netfs'", children: Input({ name: 'source_host', label: 'NFS server' }) }),
        Input({ name: 'path', label: 'Path', required: true }),
      ],
    }),
  }),
)

const posts: unknown[] = []

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [addPool.toModel()], rows: {} })
    const invoke = async (_name: string, options?: InvokeOptions) => {
      posts.push(options?.body)
      return {}
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/add-pool" workspace="Ana's lab" />
    </div>
  )
}

export const OnlyShown: StoryObj = { name: 'A hidden NFS server is not sent', render: () => <Lab /> }

export const OnlyShownChecks: StoryObj = {
  ...OnlyShown,
  name: 'A hidden NFS server is not sent (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    posts.length = 0
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'NFS share' }))
    await userEvent.type(await canvas.findByRole('textbox', { name: /NFS server/ }), 'nas.lab')
    await userEvent.click(canvas.getByRole('button', { name: 'Local directory' }))
    await userEvent.type(canvas.getByRole('textbox', { name: /Path/ }), '/srv/vms')
    await userEvent.click(canvas.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(posts).toEqual([{ type: 'dir', path: '/srv/vms' }]))
  },
}

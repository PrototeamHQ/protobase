import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, Input, Match, page, Page, Segmented, Switch } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form inputs by the answers', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A storage pool's folder: a directory on each host, or where an NFS share mounts, each asked in its own words, with a
// hint in the empty box; the server's name loses the spaces pasted around it
const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: 'Add',
      call: 'add_pool',
      children: [
        Segmented({ name: 'type', label: 'Kind', defaultValue: 'dir', choices: [{ id: 'dir', name: 'Local directory' }, { id: 'netfs', name: 'NFS share' }] }),
        Switch({
          children: [
            Match({ when: "@form.type = 'netfs'", children: [Input({ name: 'source_host', label: 'NFS server', required: true, trim: true, placeholder: 'nas.example.com' }), Input({ name: 'path', label: 'Mount point on each host', help: 'libvirt makes it and mounts the share there.', placeholder: '/mnt/nas', required: true })] }),
          ],
          fallback: Input({ name: 'path', label: 'Directory on each host', help: 'libvirt makes it when it is missing.', placeholder: '/srv/vms', required: true }),
        }),
      ],
    }),
  }),
)

const posts: Array<Record<string, unknown>> = []

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [addPool.toModel()], rows: {} })
    const invoke = async (_name: string, options?: InvokeOptions) => {
      posts.push(options?.body as Record<string, unknown>)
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

export const ByTheAnswers: StoryObj = { name: 'Words and hints by the kind', render: () => <Lab /> }

export const ByTheAnswersChecks: StoryObj = {
  ...ByTheAnswers,
  name: 'Words and hints by the kind (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    posts.length = 0
    const canvas = within(canvasElement)
    const directory = await canvas.findByRole('textbox', { name: /Directory on each host/ })
    expect(directory).toHaveAttribute('placeholder', '/srv/vms')
    await userEvent.type(directory, '/data/vms')
    await userEvent.click(canvas.getByRole('button', { name: 'NFS share' }))
    // The same answer, asked in the words of an NFS share
    const mount = await canvas.findByRole('textbox', { name: /Mount point on each host/ })
    expect(mount).toHaveAttribute('placeholder', '/mnt/nas')
    expect(mount).toHaveValue('/data/vms')
    await userEvent.type(canvas.getByRole('textbox', { name: /NFS server/ }), '  nas.lab  ')
    expect(canvas.getByRole('textbox', { name: /NFS server/ })).toHaveValue('nas.lab')
    await userEvent.click(canvas.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(posts).toEqual([{ type: 'netfs', path: '/data/vms', source_host: 'nas.lab' }]))
  },
}

export const OnAPhone: StoryObj = { ...ByTheAnswersChecks, name: 'On a phone', tags: ['play', 'phone'] }

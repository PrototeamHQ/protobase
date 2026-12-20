import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { Form, Input, page, Page } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form checked as it is typed', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A storage pool's name and folder, checked by the server as they are typed: Add waits until both are right
const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: 'Add',
      call: 'add_pool',
      validate: 'check_pool',
      children: [Input({ name: 'name', label: 'Name', required: true }), Input({ name: 'path', label: 'Directory on each host', required: true })],
    }),
  }),
)

// The same with its problems shown at once, an empty name's too
const addPoolAtOnce = page(
  'add-pool-at-once',
  Page({ title: 'Add storage pool', children: Form({ submit: 'Add', call: 'add_pool', validate: 'check_pool', validateEmpty: true, children: [Input({ name: 'name', label: 'Name' }), Input({ name: 'path', label: 'Directory on each host' })] }) }),
)

const checkPool = (body: Record<string, unknown>) => ({
  errors: {
    ...(!/^[A-Za-z0-9._-]+$/.test(String(body.name ?? '')) && { name: 'Use letters, digits, ., _ and -' }),
    ...(!String(body.path ?? '').startsWith('/') && { path: 'A full path, such as /srv/vms' }),
  },
})

const posts: unknown[] = []

const Lab = ({ url = '/add-pool' }: { url?: string }) => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [addPool.toModel(), addPoolAtOnce.toModel()], rows: {} })
    const invoke = async (name: string, options?: InvokeOptions) => {
      if (name === 'check_pool') return checkPool((options?.body ?? {}) as Record<string, unknown>)
      posts.push(options?.body)
      return {}
    }
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={url} workspace="Ana's lab" />
    </div>
  )
}

export const Checked: StoryObj = { name: 'A pool checked as it is typed', render: () => <Lab /> }

export const CheckedChecks: StoryObj = {
  ...Checked,
  name: 'A pool checked as it is typed (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    posts.length = 0
    const canvas = within(canvasElement)
    const add = await canvas.findByRole('button', { name: 'Add' })
    // Held from the start, with nothing said of what nobody answered yet
    await waitFor(() => expect(add).toBeDisabled())
    expect(canvas.queryByText('A full path, such as /srv/vms')).toBeNull()
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'fast pool')
    expect(await canvas.findByText('Use letters, digits, ., _ and -')).toBeVisible()
    await userEvent.clear(canvas.getByRole('textbox', { name: /Name/ }))
    await userEvent.type(canvas.getByRole('textbox', { name: /Name/ }), 'fast')
    await waitFor(() => expect(canvas.queryByText('Use letters, digits, ., _ and -')).toBeNull())
    await userEvent.type(canvas.getByRole('textbox', { name: /Directory/ }), '/srv/fast')
    await waitFor(() => expect(add).toBeEnabled())
    await userEvent.click(add)
    await waitFor(() => expect(posts).toEqual([{ name: 'fast', path: '/srv/fast' }]))
  },
}

export const OnAPhone: StoryObj = { ...CheckedChecks, name: 'On a phone', tags: ['play', 'phone'] }

export const AtOnce: StoryObj = {
  name: 'A problem of an empty input shown as it draws (checks)',
  render: () => <Lab url="/add-pool-at-once" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() => expect(canvas.getByText('Use letters, digits, ., _ and -')).toBeVisible())
    await waitFor(() => expect(canvas.getByText('A full path, such as /srv/vms')).toBeVisible())
  },
}

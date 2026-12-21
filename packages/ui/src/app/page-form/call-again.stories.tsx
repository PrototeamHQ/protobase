import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, FunctionCall, Input, page, Page, Show, Text } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form call that starts over', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Connected to a host, the address gives way to what the host lists, and Connect to another host starts again
const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: 'Import',
      call: 'import',
      children: [
        Show({ when: 'isNull(@data.session)', children: Input({ name: 'address', label: 'Host', required: true }) }),
        FunctionCall({
          name: 'session',
          function: 'connect',
          label: 'Connect',
          needs: ['address'],
          body: { address: '{{@form.address}}' },
          again: { label: 'Connect to another host', clears: ['address'] },
          children: Text({ children: 'Connected to {{host}}' }),
        }),
      ],
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [importVms.toModel()], rows: {} })
    const invoke = async (_name: string, options?: { body?: unknown }) => ({ host: (options?.body as { address?: string })?.address })
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-vms" workspace="Ana's lab" />
    </div>
  )
}

export const Again: StoryObj = { name: 'Connect, then connect to another host', render: () => <Lab /> }

export const AgainChecks: StoryObj = {
  ...Again,
  name: 'Connect, then connect to another host (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Host/ }), 'esx1.lab')
    await userEvent.click(canvas.getByRole('button', { name: 'Connect' }))
    // Connected: the address hides, and the call's button gives way to one that starts over
    expect(await canvas.findByText('Connected to esx1.lab')).toBeVisible()
    expect(canvas.queryByRole('textbox', { name: /Host/ })).toBeNull()
    expect(canvas.queryByRole('button', { name: 'Connect' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Connect to another host' }))
    await waitFor(() => expect(canvas.queryByText('Connected to esx1.lab')).toBeNull())
    expect(await canvas.findByRole('textbox', { name: /Host/ })).toHaveValue('')
    expect(canvas.getByRole('button', { name: 'Connect' })).toBeDisabled()
  },
}

export const OnAPhone: StoryObj = { ...AgainChecks, name: 'On a phone', tags: ['play', 'phone'] }

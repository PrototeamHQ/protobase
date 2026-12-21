import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, FunctionCall, Input, page, Page, Show, Text } from '@protobase/layout'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Composed pages/Form call that starts over from the start', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// Read a host's key, then connect; Connect to another host takes the address and the user back to where they started,
// which forgets the key too
const importVms = page(
  'import-vms',
  Page({
    title: 'Import VMs',
    children: Form({
      submit: 'Import',
      call: 'import',
      keepAnswers: true,
      children: [
        Show({ when: 'isNull(@data.session)', children: [Input({ name: 'address', label: 'Host' }), Input({ name: 'user', label: 'User', defaultValue: 'root' })] }),
        FunctionCall({
          name: 'key',
          function: 'read_key',
          label: 'Read its host key',
          needs: ['address'],
          resetOn: ['address', 'user'],
          body: { address: '{{@form.address}}' },
          children: [
            Text({ children: 'Key {{host_key}}' }),
            FunctionCall({ name: 'session', function: 'connect', label: 'Connect', body: { address: '{{@form.address}}' }, again: { label: 'Connect to another host', clears: ['address', 'user'] }, children: Text({ children: 'Connected' }) }),
          ],
        }),
      ],
    }),
  }),
)

const Lab = () => {
  const [api] = useState(() => {
    const base = fakeApi({ resources: [], pages: [importVms.toModel()], rows: {} })
    const invoke = async (name: string) => (name === 'read_key' ? { host_key: 'SHA256:k3f9' } : { session: 's-1' })
    return { ...base, client: { ...base.client, invoke } as typeof base.client }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/import-vms" workspace="Ana's lab" />
    </div>
  )
}

export const FromTheStart: StoryObj = { name: 'Another host forgets the key and starts from the defaults', render: () => <Lab /> }

export const FromTheStartChecks: StoryObj = {
  ...FromTheStart,
  name: 'Another host forgets the key and starts from the defaults (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: /Host/ }), 'esx1')
    const user = canvas.getByRole('textbox', { name: /User/ })
    await userEvent.clear(user)
    await userEvent.type(user, 'admin')
    await userEvent.click(canvas.getByRole('button', { name: 'Read its host key' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect' }))
    expect(await canvas.findByText('Connected')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Connect to another host' }))
    // The key went with the address it was for, and the user is its default again
    await waitFor(() => expect(canvas.queryByText('Key SHA256:k3f9')).toBeNull())
    expect(await canvas.findByRole('textbox', { name: /Host/ })).toHaveValue('')
    expect(canvas.getByRole('textbox', { name: /User/ })).toHaveValue('root')
  },
}

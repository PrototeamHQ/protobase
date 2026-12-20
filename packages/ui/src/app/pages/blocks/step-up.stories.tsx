import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { Action, Card, Page, StepUp, Text, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' } } as const

const meta = { title: 'Composed pages/Step-up', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

const base = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A security page: the buttons that change how the person signs in work only once they confirmed it's them, here with
// their authenticator app, whose code makes their sign-in a strong one

const sessionWith = (confirm: () => void): AuthSession => ({
  ...base,
  verifyTwoFactor: async (input) => {
    if (input.code !== '123456') throw new Error('The code did not work')
    confirm()
    return base.verifyTwoFactor(input)
  },
  account: { ...base.account, signInMethods: async () => ({ ...(await base.account.signInMethods()), account: { password: true, passkeys: 0, twoFactor: true, authenticatorApp: true } }) },
})

const keys = resource('keys')
  .table('keys')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const keysView = view<typeof keys>('keys')
  .names({ singular: 'Key', plural: 'Keys' })
  .title((r) => r.name)
  .actions((a) => [a.flow('rotate', { label: 'Rotate all keys', steps: [{ call: 'rotate-keys' }] })])

const security = page(
  'security',
  Page({
    title: 'Security',
    children: Card({ title: 'Keys', children: StepUp({ minutes: 10, children: [Text({ children: 'Rotating stops the old keys at once.' }), Action({ name: 'rotate', resource: 'keys' })] }) }),
  }),
)

const Security = ({ confirmedAt }: { confirmedAt?: string }) => {
  const [client] = useState(() => {
    let at: string | null = confirmedAt ?? null
    const created = fakeApi({ resources: [keys.toModel()], views: [keysView.toModel()], pages: [security.toModel()], rows: { keys: [] } }).client
    const strongSignInAt = async () => at
    return { client: { ...created, strongSignInAt, invoke: async () => ({ rotated: true }) } as typeof created, confirm: () => void (at = new Date().toISOString()) }
  })
  const [session] = useState(() => sessionWith(client.confirm))
  return (
    <div className="min-h-screen">
      <App client={client.client} auth={session} initialUrl="/security" />
    </div>
  )
}

/** The button shows but takes no press until the person confirms; then it works, under how long it does. */
export const ConfirmFirst: StoryObj = {
  name: 'Confirm first (checks)',
  render: () => <Security />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const confirm = await canvas.findByRole('region', { name: "Confirm it's you" })
    expect(confirm).toHaveTextContent('What follows needs you to confirm it')
    expect(canvas.getByRole('button', { name: 'Rotate all keys' }).closest('[inert]')).not.toBeNull()
    await userEvent.type(within(confirm).getAllByRole('textbox')[0]!, '123456')
    await waitFor(() => expect(canvas.getByText(/You confirmed it's you/)).toBeVisible())
    expect(canvas.getByRole('button', { name: 'Rotate all keys' }).closest('[inert]')).toBeNull()
  },
}

/** Someone who confirmed a minute ago uses it at once. */
export const AlreadyConfirmed: StoryObj = {
  name: 'Already confirmed (checks)',
  render: () => <Security confirmedAt={new Date(Date.now() - 60_000).toISOString()} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText(/You confirmed it's you/)).toBeInTheDocument()
    expect(canvas.queryByRole('region', { name: "Confirm it's you" })).toBeNull()
  },
}

/** On a phone the confirmation and the button stack. */
export const ConfirmFirstOnPhone: StoryObj = { ...ConfirmFirst, name: 'Confirm first on a phone (checks)', globals: { viewport: { value: 'mobile360' } }, tags: ['play', 'phone'] }

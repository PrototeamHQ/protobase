import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { Page, StepUp, Text, page } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// Confirm factor changes: an account with an authenticator app is offered its emailed code too, and one that adds an
// authenticator elsewhere on the page is asked for its code without a reload, as the confirmation reads again

const meta = { title: 'Composed pages/Step-up by email and read again', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const base = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

type Account = { password: boolean; passkeys: number; twoFactor: boolean; authenticatorApp: boolean }

// `mail`: whether the app sends mail, which an emailed code needs
const sessionWith = (account: () => Account, mail = false): AuthSession => ({
  ...base,
  account: { ...base.account, signInMethods: async () => ({ ...(await base.account.signInMethods()), mail, account: account() }) },
})

const factors = (props: Parameters<typeof StepUp>[0]) => page('factors', Page({ title: 'Sign-in', children: StepUp({ ...props, children: Text({ children: 'Change how you sign in.' }) }) })).toModel()

const Factors = ({ props, account, mail }: { props: Parameters<typeof StepUp>[0]; account: () => Account; mail?: boolean }) => {
  const [client] = useState(() => {
    const created = fakeApi({ resources: [], views: [], pages: [factors(props)], rows: {} }).client
    return { ...created, strongSignInAt: async () => null } as typeof created
  })
  const [session] = useState(() => sessionWith(account, mail))
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/factors" />
    </div>
  )
}

export const EmailToo: StoryObj = {
  name: 'An account with an authenticator app is offered its emailed code too (checks)',
  render: () => <Factors props={{ byEmail: 'always' }} mail account={() => ({ password: true, passkeys: 0, twoFactor: true, authenticatorApp: true })} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('textbox', { name: 'Code from your authenticator app' })).toBeVisible()
    expect(canvas.getByRole('button', { name: 'Email me a code' })).toBeVisible()
  },
}

export const NoMail: StoryObj = {
  name: 'On an app that sends no mail, an authenticator app is offered alone (checks)',
  render: () => <Factors props={{ byEmail: 'always' }} mail={false} account={() => ({ password: true, passkeys: 0, twoFactor: true, authenticatorApp: true })} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('textbox', { name: 'Code from your authenticator app' })).toBeVisible()
    expect(canvas.queryByRole('button', { name: 'Email me a code' })).toBeNull()
  },
}

let added = false
export const ReadsAgain: StoryObj = {
  name: 'An authenticator added elsewhere asks for its code without a reload (checks)',
  render: () => {
    added = false
    return <Factors props={{ rereads: 1 }} account={() => ({ password: true, passkeys: 0, twoFactor: added, authenticatorApp: added })} />
  },
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const nothing = await canvas.findByText('Add a passkey or an authenticator app on your account page first.')
    await waitFor(() => expect(nothing).toBeVisible())
    added = true
    expect(await canvas.findByRole('textbox', { name: 'Code from your authenticator app' }, { timeout: 4000 })).toBeVisible()
  },
}

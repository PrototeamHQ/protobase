import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { useState } from 'react'
import { CopyButton, Dialog, FunctionData, compileReadPlan } from '@protobase/layout'
import { App } from './app'
import { fakeClient } from './testing/fake-client'

const meta = { title: 'Sign-in route', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// A server without an anonymous role and nobody signed in yet: signing in with any password works.
const signingIn = (): AuthSession => {
  const base = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })
  let signedIn = false
  return {
    ...base,
    session: async () => (signedIn ? base.session() : undefined),
    signIn: async (email, password) => {
      signedIn = true
      return base.signIn(email, password)
    },
  }
}
const address = () => `${window.location.pathname}${window.location.search}`

// Someone signed out who opens a page of the app goes to the sign-in route in place of it, and comes back to it signed in.
export const SignedOutComesBack: StoryObj = {
  name: 'Signed out: a page opens the sign-in route, and signing in comes back to it',
  tags: ['play'],
  render: () => {
    window.history.replaceState({ protobaseIndex: 0 }, '', '/orders?filter=status%3Dopen')
    return (
      <div className="h-screen">
        <App client={fakeClient({ permissions: { create: true, update: true, delete: true, conditional: [] } })} auth={signingIn()} />
      </div>
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    expect(address()).toBe('/-/sign-in?next=%2Forders%3Ffilter%3Dstatus%253Dopen')
    expect(canvas.queryByRole('button', { name: 'Continue without signing in' })).toBeNull()
    await userEvent.type(canvas.getByLabelText('Email'), 'story@example.test')
    await userEvent.type(canvas.getByLabelText('Password'), 'correct horse battery')
    await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }))
    expect(await canvas.findByRole('button', { name: 'Profile menu' })).toBeVisible()
    await waitFor(() => expect(address()).toBe('/orders?filter=status%3Dopen'))
  },
}

// A demo app whose sign-in page says it is a demo only while the platform's public function says the demo is open
const demoSignIn = (open: boolean): AuthSession => {
  const base = signingIn()
  return {
    ...base,
    status: async () => ({
      ...(await base.status()),
      signIn: {
        notices: [{ text: 'This is a demo: sign in with the account filled in.', when: '@data.demo.open = true' }, { text: 'Questions? Mail the team.' }],
        data: { demo: { path: '/api/functions/demo-status', query: { app: 'sales' } } },
      },
    }),
    readPublic: async (path, query) => {
      expect([path, query]).toEqual(['/api/functions/demo-status', { app: 'sales' }])
      return { open }
    },
  }
}

const DemoSignIn = ({ open }: { open: boolean }) => {
  window.history.replaceState({ protobaseIndex: 0 }, '', '/-/sign-in')
  return (
    <div className="h-screen">
      <App client={fakeClient({ permissions: { create: true, update: true, delete: true, conditional: [] } })} auth={demoSignIn(open)} />
    </div>
  )
}

export const NoticeWhileARead: StoryObj = {
  name: "A sign-in notice shows while a public function's answer says so (checks)",
  tags: ['play', '!dev'],
  render: () => <DemoSignIn open />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('This is a demo: sign in with the account filled in.')).toBeVisible()
    expect(canvas.getByText('Questions? Mail the team.')).toBeVisible()
  },
}

export const NoNoticeOtherwise: StoryObj = {
  name: "A sign-in notice the function's answer does not hold for stays out (checks)",
  tags: ['play', '!dev'],
  render: () => <DemoSignIn open={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Questions? Mail the team.')).toBeVisible()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(canvas.queryByText('This is a demo: sign in with the account filled in.')).toBeNull()
  },
}

// A template's sign-in page offers "Start from it" above the form, which opens the shell's dialog of steps to copy
const steps = Dialog({ title: 'Use the Sales template', children: FunctionData({ name: 'steps', function: 'template-steps', children: CopyButton({ value: '{{command}}', label: 'Copy the command' }) }) })
const templateSignIn = (): AuthSession => {
  const base = signingIn()
  return {
    ...base,
    status: async () => ({
      ...(await base.status()),
      signIn: {
        notices: [{ text: 'This is the Sales template.', links: [{ label: 'Start from it', action: 'use_template' }] }],
        actions: [{ name: 'use_template', label: 'Use this template', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'template' }] } }],
        dialogs: [{ name: 'template', tree: steps, reads: compileReadPlan(steps, { models: {} }).plan }],
      },
    }),
  }
}

const TemplateSignIn = () => {
  const [client] = useState(() => {
    const base = fakeClient({ permissions: { create: true, update: true, delete: true, conditional: [] } })
    const invoke = async (name: string) => (name === 'template-steps' ? { command: 'npm create protobase my-sales -- --preset sales' } : undefined)
    return { ...base, invoke } as unknown as typeof base
  })
  window.history.replaceState({ protobaseIndex: 0 }, '', '/-/sign-in')
  return (
    <div className="h-screen">
      <App client={client} auth={templateSignIn()} />
    </div>
  )
}

export const ShellDialogOnSignIn: StoryObj = {
  name: "The sign-in page opens the shell's dialog of a notice's action (checks)",
  tags: ['play', '!dev'],
  render: () => <TemplateSignIn />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The notice's link is labelled as the notice says, not as the action is
    await userEvent.click(await canvas.findByRole('button', { name: 'Start from it' }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Use the Sales template' }))
    expect(await dialog.findByRole('button', { name: 'Copy the command' })).toBeVisible()
    expect(canvas.getByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
  },
}

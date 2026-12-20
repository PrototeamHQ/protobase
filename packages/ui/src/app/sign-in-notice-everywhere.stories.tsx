import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { App } from './app'
import { fakeClient } from './testing/fake-client'

// A guest app says how to open it on every page someone signed out sees, Forgot password too, while a note for the
// sign-in step stays there; the page's read is made once

const meta = { title: 'Sign-in route/A notice on every signed-out page', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

let reads = 0

const guestSignIn = (): AuthSession => {
  const base = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })
  return {
    ...base,
    session: async () => undefined,
    status: async () => ({
      ...(await base.status()),
      passwordReset: true,
      signIn: {
        notices: [
          { text: 'You are a guest of **Acme**.\nSign in with the code from your email.', when: '@data.guest.guest = true', place: 'bar', everywhere: true },
          { text: 'Questions? Mail the team.' },
        ],
        data: { guest: { path: '/api/functions/guest-app' } },
      },
    }),
    readPublic: async () => {
      reads++
      return { guest: true }
    },
  }
}

const GuestSignIn = () => {
  window.history.replaceState({ protobaseIndex: 0 }, '', '/-/sign-in')
  reads = 0
  return (
    <div className="h-screen">
      <App client={fakeClient({ permissions: { create: true, update: true, delete: true, conditional: [] } })} auth={guestSignIn()} />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'A notice shown everywhere stays on Forgot password, before its heading (checks)',
  tags: ['play', '!dev'],
  render: () => <GuestSignIn />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Acme')).toBeVisible()
    expect(canvas.getByText('Questions? Mail the team.')).toBeVisible()
    await userEvent.click(canvas.getByRole('link', { name: 'Forgot password?' }))
    const heading = await canvas.findByRole('heading', { level: 1, name: /password/i })
    const guest = canvas.getByText('Acme').closest('[role="note"]')!
    expect(guest).toHaveTextContent('Sign in with the code from your email.')
    // Before the page's heading in reading order, as on the sign-in step
    expect(guest.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The note for the sign-in step stays there, and the page's read was made once
    expect(canvas.queryByText('Questions? Mail the team.')).toBeNull()
    expect(canvas.getAllByRole('note')).toHaveLength(1)
    expect(reads).toBe(1)
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A notice shown everywhere on a phone', tags: ['play', 'phone'] }

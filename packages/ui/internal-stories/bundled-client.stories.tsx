import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useRef, useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { App } from '../src/app'
import { fakeClient } from '../src/app/testing/fake-client'
import { InternalClientProvider, type BeforeSignInProps, type InternalClient } from '../src/internal/internal-client'

const meta = { title: 'Internal/Bundled client', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// A server without an anonymous role and nobody signed in yet; trading a guest code signs the browser in, as an
// endpoint that sets the session cookie would.
const guestServer = ({ signedIn: already = false } = {}) => {
  const base = createStaticSession('story-token', { id: 'guest', email: 'guest@example.test', name: 'Guest', role: 'user' })
  let signedIn = already
  const session: AuthSession = { ...base, session: async () => (signedIn ? base.session() : undefined) }
  const exchange = async (code: string) => {
    signedIn = code === 'guest-code'
  }
  return { session, exchange }
}

// The hosting platform's client code: with `?access=<code>` it trades the code for a session and enters the app;
// without, the sign-in page shows as it would without it. Its top bar action says where the app runs.
const platformClient = (exchange: (code: string) => Promise<void>): InternalClient => {
  const GuestAccess = ({ children, params, removeParams, signedIn }: BeforeSignInProps) => {
    const [code] = useState(() => params.get('access'))
    const [failed, setFailed] = useState(false)
    const started = useRef(false)
    useEffect(() => {
      if (!code || started.current) return
      started.current = true
      removeParams(['access'])
      void exchange(code)
        .then(signedIn)
        .then((entered) => setFailed(!entered))
    }, [code, removeParams, signedIn])
    if (code && !failed) return <p role="status">Signing you in as a guest…</p>
    return children
  }
  return { beforeSignIn: GuestAccess, shellActions: () => <span>Cloud</span> }
}

const Guest = ({ address, signedIn = false, bundled = true }: { address: string; signedIn?: boolean; bundled?: boolean }) => {
  const [server] = useState(() => guestServer({ signedIn }))
  const [client] = useState(() => {
    window.history.replaceState({ protobaseIndex: 0 }, '', address)
    return bundled ? platformClient(server.exchange) : {}
  })
  return (
    <div className="h-screen">
      <InternalClientProvider value={client}>
        <App client={fakeClient({ permissions: { create: true, update: true, delete: true, conditional: [] } })} auth={server.session} />
      </InternalClientProvider>
    </div>
  )
}

const address = () => `${window.location.pathname}${window.location.search}`

export const NoneChecks: StoryObj = {
  name: 'None bundled: a guest link opens the sign-in page (checks)',
  tags: ['play', '!dev'],
  render: () => <Guest address="/orders?access=guest-code" bundled={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    expect(address()).toBe('/-/sign-in?next=%2Forders%3Faccess%3Dguest-code')
  },
}

export const GuestLinkChecks: StoryObj = {
  name: 'Bundled: a guest link signs in through it, and its top bar action shows (checks)',
  tags: ['play', '!dev'],
  render: () => <Guest address="/orders?access=guest-code" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('button', { name: 'Profile menu' })).toBeVisible()
    await canvas.findByText('SO-1')
    expect(canvas.getByText('Cloud')).toBeVisible()
    expect(canvas.queryByText('Signing you in as a guest…')).toBeNull()
    await waitFor(() => expect(address()).toBe('/orders'))
  },
}

export const WithoutLinkChecks: StoryObj = {
  name: 'Bundled: without a guest code, the sign-in page shows as before (checks)',
  tags: ['play', '!dev'],
  render: () => <Guest address="/orders" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    expect(address()).toBe('/-/sign-in?next=%2Forders')
  },
}

export const SignedInChecks: StoryObj = {
  name: 'Bundled: someone signed in gets its top bar action, without its beforeSignIn (checks)',
  tags: ['play', '!dev'],
  render: () => <Guest address="/orders?access=guest-code" signedIn />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('SO-1')
    expect(canvas.getByText('Cloud')).toBeVisible()
    expect(canvas.queryByText('Signing you in as a guest…')).toBeNull()
    expect(address()).toBe('/orders?access=guest-code')
  },
}

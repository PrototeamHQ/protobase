import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { AuthError, createStaticSession, type AuthSession } from '@protobase/client'
import { App } from '../app/app'
import type { StartCache } from '../data/start-cache/start-cache'
import { fakeApi } from '../app/testing/fake-api'
import { salesResources, salesRows, salesViews } from '../app/pages/guide/sales-domain'

// A one-time code in the address, as the app's shell declares it (`signIn.redeem`): signed out, the page takes it out
// of the address and trades it; signed in, it only takes it out.

const user = { id: 'story', email: 'sam@veldhuis.example', name: 'Sam Veldhuis', role: 'admin' }
const redeem = { param: 'access', path: '/api/functions/redeem' }

// A session whose status declares the code, signed in or out, whose function refuses the code it is given
const sessionFor = (signedIn: boolean, traded: (path: string, code: string, at: string) => Promise<string>): AuthSession => {
  const base = createStaticSession('story-token', user)
  return {
    ...base,
    status: async () => ({ ...(await base.status()), signIn: { redeem: [redeem] } }),
    ...(!signedIn && { session: async () => undefined, token: async () => undefined }),
    redeem: traded,
  }
}

// What a browser kept of a session the server has since ended: the start cache still shows the person signed in
const endedSession = async (): Promise<StartCache> => {
  const status = await createStaticSession('story-token', user).status()
  return {
    session: () => ({ user, status }) as never,
    queries: () => undefined,
    saveSession: async () => {},
    saveQueries: async () => {},
    clear: async () => {},
  }
}

const RedeemApp = ({ signedIn, traded, startCache }: { signedIn: boolean; traded: (path: string, code: string, at: string) => Promise<string>; startCache?: StartCache }) => {
  const [client] = useState(() => fakeApi({ resources: salesResources, views: salesViews, rows: salesRows }).client)
  const [auth] = useState(() => sessionFor(signedIn, traded))
  return (
    <div className="h-screen">
      <App client={client} auth={auth} initialUrl="/invoices?access=one-time" workspace="Veldhuis Supply" {...(startCache && { startCache })} />
    </div>
  )
}

const meta = { title: 'Auth/Redeem a code', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const refused = fn(async () => {
  throw new AuthError('The link could not be used', 410)
})

/** Signed out, the code is traded with the app's function, once, for the page it was opened on; a refusal says so above the sign-in page. */
export const Refused: StoryObj = {
  render: () => <RedeemApp signedIn={false} traded={refused} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('This link could not be used.')
    expect(refused).toHaveBeenCalledTimes(1)
    expect(refused).toHaveBeenCalledWith('/api/functions/redeem', 'one-time', '/invoices')
    expect(await within(canvasElement).findByLabelText('Email')).toBeVisible()
  },
}

const unused = fn(async () => 'https://platform.example/')

/** Signed in, there is nothing to trade: the code only leaves the address. */
export const SignedIn: StoryObj = {
  render: () => <RedeemApp signedIn traded={unused} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByRole('heading', { name: 'Invoices', level: 1 })).toBeVisible()
    expect(unused).not.toHaveBeenCalled()
  },
}

const notTraded = fn(async () => 'https://platform.example/')

/** Signed in, the code is forgotten: signing out later in the same tab trades nothing and shows the sign-in page. */
export const SignedInThenSignsOut: StoryObj = {
  render: () => <RedeemApp signedIn traded={notTraded} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Invoices', level: 1 })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Profile menu' }))
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Sign out' }))
    await userEvent.click(within(await within(document.body).findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: 'Sign out' }))
    expect(await canvas.findByLabelText('Email')).toBeVisible()
    expect(canvas.queryByText('Signing you in…')).toBeNull()
    expect(notTraded).not.toHaveBeenCalled()
  },
}

const unanswered = fn(async (): Promise<string> => {
  throw new TypeError('Failed to fetch')
})

/** A trade that gets no answer says so above the sign-in page, rather than signing in for good. */
export const NoAnswer: StoryObj = {
  render: () => <RedeemApp signedIn={false} traded={unanswered} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('alert')).toHaveTextContent('This link could not be used: the app did not answer.')
    await waitFor(() => expect(canvas.queryByText('Signing you in…')).toBeNull())
    expect(await canvas.findByLabelText('Email')).toBeVisible()
    expect(unanswered).toHaveBeenCalledTimes(1)
  },
}

const traded = fn(async () => {
  throw new AuthError('The link could not be used', 410)
})

/** The start cache shows a session the check then finds ended: the code, out of the address by then, is still traded. */
export const EndedSession: StoryObj = {
  loaders: [async () => ({ startCache: await endedSession() })],
  render: (_args, { loaded }) => <RedeemApp signedIn={false} traded={traded} startCache={loaded.startCache as StartCache} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('This link could not be used')
    expect(traded).toHaveBeenCalledTimes(1)
    expect(traded).toHaveBeenCalledWith('/api/functions/redeem', 'one-time', '/invoices')
  },
}


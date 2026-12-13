import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { f, resource, signInPath, view } from '@protobase/schema'
import { themeStorageKey } from '../theme/theme-preference'
import { App } from './app'
import { fakeApi } from './testing/fake-api'
import { fakeClient } from './testing/fake-client'
import { fakeRelay } from './testing/fake-relay'

const meta = { title: 'Visitor', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// A server with an anonymous role and nobody signed in: the status says visitors may browse, and there is no session.
const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })
const visitorSession: AuthSession = {
  ...signedIn,
  status: async () => ({ ...(await signedIn.status()), anonymous: true }),
  session: async () => undefined,
}

export const Browsing: StoryObj = {
  tags: ['play'],
  render: () => (
    <div className="h-screen">
      <App client={fakeClient({ permissions: { create: false, update: false, delete: false, conditional: [] } })} auth={visitorSession} initialUrl="/orders" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('SO-1')
    expect(canvas.queryByRole('button', { name: 'Profile menu' })).toBeNull()
    expect(canvas.queryByRole('link', { name: /New order/ })).toBeNull()
    // "Sign in" is a link to the sign-in route, which the browser shows and can open in a new tab
    const signIn = canvas.getByRole('link', { name: 'Sign in' })
    expect(signIn).toHaveAttribute('href', signInPath({ next: '/orders' }))
    await userEvent.click(signIn)
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Continue without signing in' }))
    expect(await canvas.findByText('SO-1')).toBeVisible()
  },
}

// The sign-in route and its steps are pages of their own in the tab's history: Back from them returns to the step
// before, then to browsing the page "Sign in" was pressed on, and Forward opens the sign-in route again.
const resettingSession: AuthSession = { ...visitorSession, status: async () => ({ ...(await visitorSession.status()), passwordReset: true }) }
const address = () => `${window.location.pathname}${window.location.search}`

export const BackFromSignIn: StoryObj = {
  tags: ['play'],
  render: () => {
    window.history.replaceState({ protobaseIndex: 0 }, '', '/orders')
    return (
      <div className="h-screen">
        <App client={fakeClient({ permissions: { create: false, update: false, delete: false, conditional: [] } })} auth={resettingSession} />
      </div>
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('SO-1')
    await userEvent.click(canvas.getByRole('link', { name: 'Sign in' }))
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    expect(address()).toBe('/-/sign-in?next=%2Forders')
    await userEvent.click(canvas.getByRole('link', { name: 'Forgot password?' }))
    expect(await canvas.findByRole('heading', { name: 'Reset your password' })).toBeVisible()
    expect(address()).toBe('/-/sign-in?step=forgot-password&next=%2Forders')

    window.history.back()
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    window.history.back()
    expect(await canvas.findByText('SO-1')).toBeVisible()
    expect(canvas.queryByRole('heading', { name: 'Sign in to Protobase' })).toBeNull()
    await waitFor(() => expect(address()).toBe('/orders'))

    window.history.forward()
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
  },
}

// A visitor picks a theme above "Sign in", as a signed-in user does in the profile menu, and the sign-in page keeps it.
export const PickingTheme: StoryObj = {
  name: 'Picking a theme',
  tags: ['play'],
  render: () => (
    <div className="h-screen">
      <App client={fakeClient({ permissions: { create: false, update: false, delete: false, conditional: [] } })} auth={visitorSession} initialUrl="/orders" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('SO-1')
    const group = within(canvas.getByRole('group', { name: 'Theme' }))
    await userEvent.click(group.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(themeStorageKey)).toBe('dark')
    expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(15, 15, 17)')

    await userEvent.click(canvas.getByRole('link', { name: 'Sign in' }))
    expect(await canvas.findByRole('heading', { name: 'Sign in to Protobase' })).toBeVisible()
    expect(document.documentElement.dataset.theme).toBe('dark')
  },
}

// A visitor the view grants the orders' website gets the action rail's link to it, named after its host, opening it
// in a new tab with neither the opener nor the referrer; an order without a web address has no link.
const readOnly = { create: false, update: false, delete: false, conditional: [] }
const websiteLink = { name: 'website', label: 'View on {{host}}', icon: 'external-link', bulk: false, run: { kind: 'link' as const, href: '{{website}}' } }
const websites = { 'SO-1': 'https://www.shop.example/orders/SO-1?ref=a&b=1', 'SO-2': null, 'SO-3': 'javascript:alert(1)' }

export const LinkToRecordUrl: StoryObj = {
  name: "Link to a record's URL",
  tags: ['play'],
  render: () => (
    <div className="h-screen">
      <App client={fakeClient({ permissions: readOnly, actions: [websiteLink], websites })} auth={visitorSession} initialUrl="/orders/o1" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const link = await canvas.findByRole('link', { name: 'View on shop.example' })
    expect(link).toHaveAttribute('href', 'https://www.shop.example/orders/SO-1?ref=a&b=1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noreferrer')
  },
}

export const NoRecordUrl: StoryObj = {
  name: "No record's URL",
  tags: ['play'],
  render: () => (
    <div className="h-screen">
      <App client={fakeClient({ permissions: readOnly, actions: [websiteLink], websites })} auth={visitorSession} initialUrl="/orders/o3" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByRole('heading', { name: 'SO-3' })
    expect(canvas.queryByRole('link', { name: /View on/ })).toBeNull()
    expect(canvas.queryByRole('heading', { name: 'Actions' })).toBeNull()
  },
}

// A visitor of an app with the relay follows their list over it, as someone signed in does: a post another person
// writes shows without a reload.
const posts = resource('posts').table('posts').fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text() }).primaryKey((r) => r.id).live()
const postsView = view<typeof posts>('posts').title((r) => r.title).names({ singular: 'Post', plural: 'Posts' })
let relay = fakeRelay()
let storedPosts: Array<Record<string, unknown>> = []

const LivePosts = ({ noticed = [] }: { noticed?: string[] }) => {
  const [client] = useState(() => {
    relay = fakeRelay({ noticed })
    const created = fakeApi({ resources: [posts.toModel()], views: [postsView.toModel()], rows: { posts: [{ id: 1, title: 'Hello' }] }, permissions: { posts: readOnly }, relay })
    storedPosts = created.rows.posts!
    return created.client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={visitorSession} initialUrl="/posts" />
    </div>
  )
}

export const LiveListOverRelay: StoryObj = {
  name: 'A live list over the relay',
  tags: ['play'],
  render: () => <LivePosts />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Hello')
    storedPosts.push({ id: 2, title: 'Written by someone else' })
    relay.push([{ resource: 'posts', key: '2', operation: 'create' }])
    expect(await canvas.findByText('Written by someone else')).toBeVisible()
  },
}

// Posts are an open channel's records too, whose notices reach members only: a visitor, a member of none, still
// follows the list over its live query.
export const LiveListBesideOpenChannel: StoryObj = {
  name: 'A live list over the relay, of an open channel',
  tags: ['play'],
  render: () => <LivePosts noticed={['posts']} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Hello')
    storedPosts.push({ id: 2, title: 'Written by someone else' })
    relay.push([{ resource: 'posts', key: '2', operation: 'create' }])
    expect(await canvas.findByText('Written by someone else')).toBeVisible()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { Field } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { fakeRelay } from '../../testing/fake-relay'

const meta = { title: 'Plugins/Field types/Members in a sidebar row', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

// Direct messages whose sidebar rows draw their members field: the other people's presence, never the reader's
const directMessages = resource('direct_messages')
  .table('direct_messages')
  // `member_ids_names` is the reader field the server adds for the `members` title and works out for each reader, here Sanne
  .fields({ id: f.integer().filterable().sortable(), member_ids: f.json(), member_ids_names: f.text().readOnly().optional(), created_at: f.timestamp().filterable().sortable() })
  .primaryKey((r) => r.id)

const directMessagesView = view<typeof directMessages>('direct_messages')
  .names({ singular: 'Message', plural: 'Direct messages' })
  .nav({ recent: { orderBy: 'created_at desc', limit: 5, row: Field({ source: 'member_ids', label: false }) } })
  .titleFrom('members', (r) => [r.member_ids])
  .fields((r) => ({ member_ids: r.member_ids.label('People').widget('members') }))
  .list((r) => ({ columns: [r.member_ids, r.created_at] }))

const acme = { id: 'org-acme', name: 'Acme', slug: 'acme', logo: null }
const people = [
  { id: 'u-bo', name: 'Bo Jansen' },
  { id: 'u-sanne', name: 'Sanne de Vries' },
  { id: 'u-jan', name: 'Jan Smit' },
]

/** Sanne, signed in to Acme. */
const session: AuthSession = (() => {
  const base = createStaticSession('story-token', { id: 'u-sanne', email: 'sanne@acme.example', name: 'Sanne de Vries', role: 'user' })
  return {
    ...base,
    status: async () => ({ ...(await base.status()), organizations: { create: 'everyone', roles: [] } }),
    organizations: {
      ...base.organizations,
      list: async () => [acme],
      current: async () => ({ organization: acme, role: 'member', appRoles: [], memberId: 'm-sanne', globalRoles: [] }),
      people: async () => people,
    },
  }
})()

// The app's presence, as the relay reads it: Bo online, Jan away, Sanne herself online
const presence = resource('presence')
  .table('presence')
  .fields({ user_id: f.text().filterable(), status: f.enum(['online', 'away', 'offline']), at: f.timestamp() })
  .primaryKey((r) => r.user_id)

const rows = {
  presence: [
    { user_id: 'u-bo', status: 'online', at: '2026-12-02T09:00:00Z' },
    { user_id: 'u-jan', status: 'away', at: '2026-12-02T09:00:00Z' },
    { user_id: 'u-sanne', status: 'online', at: '2026-12-02T09:00:00Z' },
  ],
  direct_messages: [
    { id: 1, member_ids: ['u-sanne', 'u-bo'], member_ids_names: 'Bo Jansen', created_at: '2026-12-02T09:00:00Z' },
    { id: 2, member_ids: ['u-sanne', 'u-bo', 'u-jan'], member_ids_names: 'Bo Jansen, Jan Smit', created_at: '2026-12-01T09:00:00Z' },
  ],
}


const Workspace = () => {
  const [api] = useState(() =>
    fakeApi({ resources: [directMessages.toModel(), presence.toModel()], views: [directMessagesView.toModel()], rows, relay: fakeRelay({ presence: { resource: 'presence', user: 'user_id', status: 'status', at: 'at' } }) }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/direct_messages" workspace="Acme" />
    </div>
  )
}

const phone360 = { name: 'Phone 360', styles: { width: '360px', height: '740px' }, type: 'mobile' }

export const InTheSidebar: StoryObj = { name: 'In the sidebar', render: () => <Workspace /> }

export const OnAPhone: StoryObj = {
  name: 'On a phone',
  render: () => <Workspace />,
  parameters: { viewport: { options: { phone360 } } },
  globals: { viewport: { value: 'phone360' } },
}

// Each row is one link, titled by the other people, which their presence describes: Bo's alone, or each person's by name
const checkRows = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  const bo = await canvas.findByRole('link', { name: 'Bo Jansen' })
  await waitFor(() => expect(bo).toHaveAccessibleDescription('Online'))
  const group = canvas.getByRole('link', { name: 'Bo Jansen, Jan Smit' })
  await waitFor(() => expect(group).toHaveAccessibleDescription('Bo Jansen, Online; Jan Smit, Away'))
  expect(group.querySelector('[title]:not(a)')).toHaveAttribute('title', 'Bo Jansen, Online; Jan Smit, Away')
  expect(group.querySelectorAll('[data-tone]')).toHaveLength(2)
  expect(group.querySelector('a')).toBeNull()
}

/** A row shows its other people's presence after the title, the reader's own left out. */
export const InTheSidebarChecks: StoryObj = {
  ...InTheSidebar,
  name: 'In the sidebar (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => checkRows(canvasElement),
}

/** On a phone the drawer's rows show the same. */
export const OnAPhoneChecks: StoryObj = {
  ...OnAPhone,
  name: 'On a phone (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Open navigation' }))
    // The drawer is modal: the page under it, whose list draws the same records as cards, is not read while it is open
    await checkRows(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Navigation' }))
  },
}

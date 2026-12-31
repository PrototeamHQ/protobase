import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions, type StoppedSync } from '@protobase/client'
import { f, l, resource, syncSource, view } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'

const meta = { title: 'Sync/Stopped', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })
const crm = syncSource({ name: 'crm', label: 'CRM', url: 'https://crm.example.com', every: '1 minute' })

const contacts = resource('contacts')
  .table('contacts')
  .fields({ id: f.integer().readOnly().sortable(), external_id: f.text().optional().readOnly(), name: f.text().readOnly() })
  .primaryKey((r) => r.id)
  .sync(crm, { path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: { name: 'name' } })
const contactsView = view<typeof contacts>('contacts').title((r) => r.name).icon('users').names({ singular: 'Contact', plural: 'Contacts' }).list((r) => ({ columns: [r.name] }))

// What the server serves admins only, over what the syncs wait for.
const issues = resource('sync_issues')
  .table('sync.issues')
  .fields({ id: f.text().readOnly(), resource: f.text().readOnly(), kind: f.enum(['stopped', 'not_taken']).readOnly(), reason: f.text().optional().readOnly() })
  .primaryKey((r) => r.id)
const issuesView = view<typeof issues>('sync_issues').title((r) => r.resource).names({ singular: 'Sync issue', plural: 'Sync issues' })
  .fields((r) => ({ kind: r.kind.label('What').valueLabels({ stopped: 'Sync stopped', not_taken: 'Row not taken' }), resource: r.resource.label('Resource'), reason: r.reason.label('Reason') }))
  .list((r) => ({ columns: [r.kind, r.resource, r.reason] })).layout((r) => [l.section('What happened', [r.kind, r.reason])])

const rows = {
  contacts: [{ id: 1, external_id: 'c1', name: 'Ada Lovelace' }, { id: 2, external_id: 'c2', name: 'Ben Moore' }],
  sync_issues: [{ id: 'stopped:contacts', resource: 'contacts', kind: 'stopped', reason: 'GET contacts: 401 {"error":"invalid token"}' }],
}
const readOnly: ResourcePermissions = { read: true, create: false, update: false, delete: false, conditional: [] }
const stopped: StoppedSync = { resource: 'contacts', source: 'crm', since: '2026-12-31T17:31:00Z', cause: 'credentials' }

const Contacts = ({ admin, answer }: { admin: boolean; answer: StoppedSync[] }) => {
  const [client] = useState(() => {
    const api = fakeApi({
      resources: [contacts.toModel(), ...(admin ? [issues.toModel()] : [])],
      views: [contactsView.toModel(), ...(admin ? [issuesView.toModel()] : [])],
      rows,
      permissions: { contacts: readOnly, ...(admin && { sync_issues: readOnly }) },
    })
    return { ...api.client, syncStatus: async () => answer }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/contacts" />
    </div>
  )
}

const notice = /^The connection with CRM stopped working on .*, because CRM no longer accepts this app's sign-in\. Changes made in CRM do not show here until it works again\.$/

/** For an admin: the sign in the sidebar, the notice above the list, and its link to what the source answered. */
export const ForAnAdmin: StoryObj = {
  tags: ['play'],
  render: () => <Contacts admin answer={[stopped]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const alert = await canvas.findByRole('alert')
    expect(within(alert).getByText(notice)).toBeVisible()
    expect(canvas.getByRole('link', { name: /^Contacts: The connection with CRM stopped working/ })).toBeVisible()
    expect(await canvas.findByText('Ada Lovelace')).toBeVisible()
    const details = within(alert).getByRole('link', { name: 'Details' })
    expect(details).toHaveAttribute('href', '/sync_issues')
    await userEvent.click(details)
    await canvas.findByText(/401/)
  },
}

/** For someone who may not see the admins' lists: the same sign and notice, without the link. */
export const ForSomeoneElse: StoryObj = {
  tags: ['play'],
  render: () => <Contacts admin={false} answer={[stopped]} />,
  play: async ({ canvasElement }) => {
    const alert = await within(canvasElement).findByRole('alert')
    expect(within(alert).getByText(notice)).toBeVisible()
    expect(within(alert).queryByRole('link')).toBeNull()
  },
}

/** A sync that works shows nothing. */
export const Working: StoryObj = {
  tags: ['play'],
  render: () => <Contacts admin answer={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Ada Lovelace')
    expect(canvas.queryByRole('alert')).toBeNull()
    expect(within(canvas.getByRole('navigation', { name: 'Resources' })).getByRole('link', { name: 'Contacts' })).toBeVisible()
  },
}

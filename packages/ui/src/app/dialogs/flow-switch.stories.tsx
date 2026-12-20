import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type AuthSession } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Flow dialogs/Switch organization', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const base = createStaticSession('story-token', { id: 'story', email: 'staff@example.test', name: 'Sam Staff', role: 'admin' })

// A support queue: staff open a ticket's app, which lives in the customer's workspace, so the flow switches to that
// organization first, then goes to the app's record, which the app reads for that organization, with no reload

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly().filterable().sortable(), subject: f.text(), organization_id: f.text(), app_id: f.integer() })
  .primaryKey((r) => r.id)
const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const ticketsView = view<typeof tickets>('tickets')
  .names({ singular: 'Ticket', plural: 'Tickets' })
  .title((r) => r.subject)
  .actions((a) => [a.flow('open_app', { label: 'Open the app', steps: [{ switchOrganization: '{{organization_id}}' }, { go: { kind: 'record', resource: 'apps', key: '{{app_id}}' } }] })])
const appsView = view<typeof apps>('apps').names({ singular: 'App', plural: 'Apps' }).title((r) => r.name)

/** The organizations the session switched to, in order. */
const switched: string[] = []

const Queue = () => {
  const [client] = useState(() => fakeApi({ resources: [tickets.toModel(), apps.toModel()], views: [ticketsView.toModel(), appsView.toModel()], rows: { tickets: [{ id: 3, subject: 'Cannot sign in', organization_id: 'org-acme', app_id: 9 }], apps: [{ id: 9, name: 'acme-shop' }] } }).client)
  const [session] = useState<AuthSession>(() => ({
    ...base,
    organizations: {
      ...base.organizations,
      switchTo: async (id) => {
        switched.push(String(id))
        return { organizationId: id }
      },
    },
  }))
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/tickets/3" />
    </div>
  )
}

/** Open switches the session to the ticket's organization, then opens the app's page there. */
export const OpenTheApp: StoryObj = {
  name: "Open a ticket's app in its organization (checks)",
  render: () => <Queue />,
  tags: ['play'],
  play: async ({ canvasElement }) => {
    switched.length = 0
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Open the app' }))
    await waitFor(async () => expect(await canvas.findByRole('heading', { name: 'acme-shop', level: 1 })).toBeVisible())
    expect(switched).toEqual(['org-acme'])
  },
}

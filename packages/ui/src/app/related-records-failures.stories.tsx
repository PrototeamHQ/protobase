import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession } from '@protobase/client'
import { f, l, resource, view } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'

// An organization's rail counts what points at it. Grants' count fails once, as when the database is out of
// connections, then answers; bounces' fails each time; notes are refused to this reader. A failure of the server
// leaves its relation in the rail, read again or shown without a number; only a refusal leaves it out.

const meta = { title: 'Record page/Related records when a count fails', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const organizations = resource('organizations').table('organizations').fields({ id: f.integer().readOnly().filterable(), name: f.text() }).primaryKey((r) => r.id)
const pointing = (name: string) => resource(name).table(name).fields({ id: f.integer().readOnly().filterable(), organization_id: f.relation('organizations').filterable() }).primaryKey((r) => r.id)
const resources = [organizations.toModel(), ...['grants', 'bounces', 'notes'].map((name) => pointing(name).toModel())]
const views = [
  view<typeof organizations>('organizations').title((r) => r.name).names({ singular: 'Organization', plural: 'Organizations' }).layout((r) => [l.section('Organization', [r.name])]).toModel(),
  ...[['grants', 'Grants'], ['bounces', 'Bounces'], ['notes', 'Notes']].map(([name, plural]) => view(name!).names({ singular: plural!, plural: plural! }).toModel()),
]
const rows = { organizations: [{ id: 1, name: 'Acme' }], grants: [{ id: 1, organization_id: 1 }, { id: 2, organization_id: 1 }], bounces: [], notes: [] }

const serverDown = () => new ApiError({ type: 'urn:protobase:problem:internal', title: 'Internal Server Error', status: 500, detail: 'sorry, too many clients already' })

const Organization = () => {
  const [client] = useState(() => {
    window.history.replaceState(null, '', '/organizations/1')
    const base = fakeApi({ resources, views, rows }).client
    let grantsFailed = false
    const list: typeof base.list = async (name, params) => {
      if (name === 'grants' && !grantsFailed) {
        grantsFailed = true
        throw serverDown()
      }
      if (name === 'bounces') throw new ApiError({ type: 'urn:protobase:problem:unavailable', title: 'Service Unavailable', status: 503, detail: 'The database is busy' })
      if (name === 'notes') throw new ApiError({ type: 'urn:protobase:problem:forbidden', title: 'Forbidden', status: 403 })
      return base.list(name, params)
    }
    return { ...base, list }
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A count the server fails keeps its relation in the rail; a refused one goes (checks)",
  render: () => <Organization />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const rail = within((await canvas.findByRole('heading', { name: 'Related records' })).parentElement!)
    // Read again after its first failure, it shows its number
    expect(await rail.findByRole('link', { name: 'Grants 2' }, { timeout: 8000 })).toBeVisible()
    // Failing each time, it stays, a link without a number
    await waitFor(() => expect(rail.getByRole('link', { name: 'Bounces' })).toBeVisible(), { timeout: 8000 })
    expect(rail.queryByRole('link', { name: /Notes/ })).toBeNull()
  },
}

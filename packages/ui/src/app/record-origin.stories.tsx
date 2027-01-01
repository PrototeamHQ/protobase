import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { f, l, resource, view } from '@protobase/schema'
import { App } from './app'
import { fakeApi } from './testing/fake-api'

// What someone does on a record before going back: each way ends at the filtered list they started from

const meta = { title: 'Record page/Back to the filtered list', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const clients = resource('clients')
  .table('clients')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() })
  .primaryKey((r) => r.id)

const jobs = resource('jobs')
  .table('jobs')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text(), status: f.text().filterable(), client_id: f.relation('clients').optional().filterable() })
  .primaryKey((r) => r.id)

const clientsView = view<typeof clients>('clients')
  .title((r) => r.name)
  .names({ singular: 'Client', plural: 'Clients' })
  .layout((r) => [l.section('Client', [r.name]), l.related('Their jobs', { resource: 'jobs', field: 'client_id', columns: ['title', 'status'] })])

const jobsView = view<typeof jobs>('jobs')
  .title((r) => r.title)
  .names({ singular: 'Job', plural: 'Jobs' })
  .recordMode('read')
  .list((r) => ({ columns: [r.title, r.status] }))
  .layout((r) => [l.tab('Work', [l.section('Work', [r.title, r.status])]), l.tab('Who', [l.section('For', [r.client_id])])])

const rows = {
  clients: [{ id: 1, name: 'Ada de Vries' }],
  jobs: [
    { id: 1, title: 'Fix the leak', status: 'open', client_id: 1 },
    { id: 2, title: 'Fit a boiler', status: 'done', client_id: 1 },
  ],
}

const filtered = '/jobs?filter=status%20%3D%20%27open%27'

const Jobs = ({ auth = session }: { auth?: typeof session }) => {
  const [api] = useState(() => {
    return fakeApi({ resources: [clients.toModel(), jobs.toModel()], views: [clientsView.toModel(), jobsView.toModel()], rows: structuredClone(rows) })
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={auth} />
    </div>
  )
}

const renderJobs = () => {
  window.history.replaceState({ protobaseIndex: 0 }, '', filtered)
  return <Jobs />
}

const shownAt = (path: string) => waitFor(() => expect(window.location.pathname).toBe(path))
const main = (canvasElement: HTMLElement) => within(canvasElement.querySelector('main')!)
const heading = (canvasElement: HTMLElement, name: string) => within(canvasElement).findByRole('heading', { name, level: 1 })
const follow = async (canvasElement: HTMLElement, name: string) => userEvent.click(await main(canvasElement).findByRole('link', { name }))

const openList = async (canvasElement: HTMLElement) => {
  await heading(canvasElement, 'Jobs')
  await main(canvasElement).findByText('Fix the leak')
}

const openJob = async (canvasElement: HTMLElement) => {
  await userEvent.click(await main(canvasElement).findByText('Fix the leak'))
  await heading(canvasElement, 'Fix the leak')
}

/** The trail's last crumb leads to the list as it was filtered, and following it shows that list. */
const checkBackToList = async (canvasElement: HTMLElement) => {
  const trail = within(within(canvasElement).getByRole('navigation', { name: 'Breadcrumb' }))
  const links = trail.getAllByRole('link')
  expect(links).toHaveLength(1)
  expect(links[0]).toHaveTextContent('Jobs')
  expect(new URL(links[0]!.getAttribute('href')!, window.location.origin).searchParams.get('filter')).toBe("status = 'open'")
  await userEvent.click(links[0]!)
  await openList(canvasElement)
  expect(new URLSearchParams(window.location.search).get('filter')).toBe("status = 'open'")
  expect(main(canvasElement).queryByText('Fit a boiler')).toBeNull()
}

export const ThereAndBackChecks: StoryObj = {
  name: 'A record reached again through a related one still leads to the list (checks)',
  tags: ['play', '!dev'],
  render: renderJobs,
  play: async ({ canvasElement }) => {
    await openList(canvasElement)
    await openJob(canvasElement)
    await userEvent.click(await main(canvasElement).findByRole('tab', { name: 'Who' }))
    await follow(canvasElement, 'Ada de Vries')
    await heading(canvasElement, 'Ada de Vries')
    await openJob(canvasElement)
    await shownAt('/jobs/1')
    await checkBackToList(canvasElement)
  },
}

export const TabsAndEditChecks: StoryObj = {
  name: 'Switching tabs and editing keep the way to the list (checks)',
  tags: ['play', '!dev'],
  render: renderJobs,
  play: async ({ canvasElement }) => {
    await openList(canvasElement)
    await openJob(canvasElement)
    await userEvent.click(await main(canvasElement).findByRole('tab', { name: 'Who' }))
    await userEvent.click(await main(canvasElement).findByRole('tab', { name: 'Work' }))
    await follow(canvasElement, 'Edit')
    const title = await main(canvasElement).findByDisplayValue('Fix the leak')
    await userEvent.type(title, ' today')
    await userEvent.click(main(canvasElement).getByRole('button', { name: 'Save' }))
    await heading(canvasElement, 'Fix the leak today')
    await waitFor(() => expect(window.location.search).not.toContain('edit=true'))
    await userEvent.click(within(within(canvasElement).getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Jobs' }))
    await heading(canvasElement, 'Jobs')
    await main(canvasElement).findByText('Fix the leak today')
    expect(new URLSearchParams(window.location.search).get('filter')).toBe("status = 'open'")
  },
}

export const CreateChecks: StoryObj = {
  name: 'A record just created leads to the list it was added from (checks)',
  tags: ['play', '!dev'],
  render: renderJobs,
  play: async ({ canvasElement }) => {
    await openList(canvasElement)
    await follow(canvasElement, 'New job')
    await userEvent.type(await main(canvasElement).findByRole('textbox', { name: /^Title/ }), 'Clear the drain')
    await userEvent.type(main(canvasElement).getByRole('textbox', { name: /^Status/ }), 'open')
    await userEvent.click(main(canvasElement).getByRole('button', { name: /^Create/ }))
    await heading(canvasElement, 'Clear the drain')
    await checkBackToList(canvasElement)
  },
}

const other = createStaticSession('other-token', { id: 'other', email: 'other@example.test', name: 'Other User', role: 'admin' })

// The next person at the same browser: the app starts again in the same tab, with the history the first one left
const SharedBrowser = () => {
  const [second, setSecond] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setSecond(true)}>Switch account</button>
      <Jobs key={second ? 'second' : 'first'} {...(second && { auth: other })} />
    </>
  )
}

export const AccountSwitchChecks: StoryObj = {
  name: "Another account never sees the trail the one before left in the tab's history (checks)",
  tags: ['play', '!dev'],
  render: () => {
    window.history.replaceState({ protobaseIndex: 0 }, '', filtered)
    return <SharedBrowser />
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trail = () => within(canvas.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('link').map((link) => link.getAttribute('href'))
    const stored = () => (window.history.state as { protobaseOrigin?: unknown }).protobaseOrigin
    await openList(canvasElement)
    await openJob(canvasElement)
    await userEvent.click(await main(canvasElement).findByRole('tab', { name: 'Who' }))
    await follow(canvasElement, 'Ada de Vries')
    await heading(canvasElement, 'Ada de Vries')
    expect(trail()).toHaveLength(2)
    expect(stored()).toBeDefined()

    await userEvent.click(canvas.getByRole('button', { name: 'Switch account' }))
    await heading(canvasElement, 'Ada de Vries')
    await waitFor(() => expect(trail()).toEqual(['/clients']))
    await waitFor(() => expect(stored()).toBeUndefined())

    window.history.back()
    await shownAt('/jobs/1')
    await heading(canvasElement, 'Fix the leak')
    expect(trail()).toEqual(['/jobs'])
    await waitFor(() => expect(stored()).toBeUndefined())
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, NetworkError, type AuthSession } from '@protobase/client'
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

const Jobs = ({ auth = session }: { auth?: AuthSession }) => {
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

/** Who is signed in to the app in a frame, as a session cookie says for every tab. */
const signedInKey = 'story:signed-in'

const forgetStories = () => {
  for (const key of ['protobase:page-origins', signedInKey]) window.sessionStorage.removeItem(key)
}

const other = createStaticSession('other-token', { id: 'other', email: 'other@example.test', name: 'Other User', role: 'admin' })

/** The same person, working in the organization `id`. */
const inOrganization = (id: string): AuthSession => {
  const organization = { id, name: id, slug: id, logo: null }
  return {
    ...session,
    status: async () => ({ ...(await session.status()), organizations: { create: 'everyone', roles: [] } }),
    organizations: { ...session.organizations, current: async () => ({ organization, role: 'owner', appRoles: [], memberId: `m-${id}`, globalRoles: [] }), list: async () => [organization], myInvitations: async () => [] },
  }
}

// The app starts again in the same tab as someone else, or in another organization, with the history left so far
const SharedTab = ({ first, second }: { first: AuthSession; second: AuthSession }) => {
  const [switched, setSwitched] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setSwitched(true)}>Switch</button>
      <Jobs key={switched ? 'second' : 'first'} auth={switched ? second : first} />
    </>
  )
}

const trailLinks = (canvasElement: HTMLElement) => within(within(canvasElement).getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('link').map((link) => link.getAttribute('href'))

/** Everything the tab keeps that outlives the page: this history entry's state and the storages. */
const keptInTab = () => decodeURIComponent(JSON.stringify([window.history.state, { ...window.sessionStorage }]))
const expectNothingKept = () => {
  for (const secret of ['Fix the leak', 'Ada de Vries', "status = 'open'"]) expect(keptInTab()).not.toContain(secret)
}

/** From the filtered list to a job and on to its client, whose trail then names both. */
const openClient = async (canvasElement: HTMLElement) => {
  await openList(canvasElement)
  await openJob(canvasElement)
  await userEvent.click(await main(canvasElement).findByRole('tab', { name: 'Who' }))
  await follow(canvasElement, 'Ada de Vries')
  await heading(canvasElement, 'Ada de Vries')
  await waitFor(() => expect(trailLinks(canvasElement)).toHaveLength(2))
  expect(keptInTab()).toContain('Fix the leak')
}

const switchPlay: StoryObj['play'] = async ({ canvasElement }) => {
  await openClient(canvasElement)
  // The history itself never holds a title or a filter
  expect(decodeURIComponent(JSON.stringify(window.history.state))).not.toMatch(/Fix the leak|status/)

  await userEvent.click(within(canvasElement).getByRole('button', { name: 'Switch' }))
  await heading(canvasElement, 'Ada de Vries')
  await waitFor(() => expect(trailLinks(canvasElement)).toEqual(['/clients']))
  await waitFor(expectNothingKept)

  window.history.back()
  await shownAt('/jobs/1')
  await heading(canvasElement, 'Fix the leak')
  expect(trailLinks(canvasElement)).toEqual(['/jobs'])
  expectNothingKept()

  // The entry behind is the list with the first reader's filter: the breadcrumb opens the list without it instead
  await userEvent.click(within(within(canvasElement).getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Jobs' }))
  await heading(canvasElement, 'Jobs')
  expect(await main(canvasElement).findByText('Fit a boiler')).toBeVisible()
  expect(new URLSearchParams(window.location.search).get('filter') ?? '').toBe('')
}

const renderShared = (first: AuthSession, second: AuthSession) => () => {
  forgetStories()
  window.history.replaceState({ protobaseIndex: 0 }, '', filtered)
  return <SharedTab first={first} second={second} />
}

export const AccountSwitchChecks: StoryObj = {
  name: 'Another account never gets the trail the one before left (checks)',
  tags: ['play', '!dev'],
  render: renderShared(session, other),
  play: switchPlay,
}

export const OrganizationSwitchChecks: StoryObj = {
  name: 'Another organization of the same account never gets the trail of the one before (checks)',
  tags: ['play', '!dev'],
  render: renderShared(inOrganization('acme'), inOrganization('beta')),
  play: switchPlay,
}

const unreadable = inOrganization('beta')

export const UnreadOrganizationChecks: StoryObj = {
  name: 'A switch whose organization cannot be read leaves no title or filter in the tab (checks)',
  tags: ['play', '!dev'],
  render: renderShared(inOrganization('acme'), { ...unreadable, organizations: { ...unreadable.organizations, current: () => Promise.reject(new NetworkError()) } }),
  play: async ({ canvasElement }) => {
    await openClient(canvasElement)
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Switch' }))
    await waitFor(expectNothingKept)
  },
}

export const SignOutChecks: StoryObj = {
  name: 'Signing out leaves no title or filter in the tab (checks)',
  tags: ['play', '!dev'],
  render: renderShared(session, other),
  play: async ({ canvasElement }) => {
    await openClient(canvasElement)
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Profile menu' }))
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Sign out' }))
    await userEvent.click(within(await within(document.body).findByRole('dialog', { name: 'Sign out?' })).getByRole('button', { name: 'Sign out' }))
    expect(await within(canvasElement).findByLabelText('Email')).toBeVisible()
    await waitFor(expectNothingKept)
    // Nor in the entry before this one, which asks to sign in too
    const index = () => (window.history.state as { protobaseIndex: number }).protobaseIndex
    const left = index()
    window.history.back()
    await waitFor(() => expect(index()).toBe(left - 1))
    expect(await within(canvasElement).findByLabelText('Email')).toBeVisible()
    expectNothingKept()
  },
}

// The app in a frame of its own, which a story can reload. Its session asks who is signed in each time, as a cookie says
// for every tab; the one it starts with draws the page.
const signedInNow = () => window.sessionStorage.getItem(signedInKey)

export const InAFrame: StoryObj = {
  name: 'The app in a frame, for the checks below',
  tags: ['!dev'],
  render: () => {
    const who = signedInNow()
    window.history.replaceState({ protobaseIndex: 0, ...window.history.state }, '', who ? '/clients/1' : filtered)
    const auth = who === 'other' ? other : session
    return <Jobs auth={{ ...auth, session: async () => (signedInNow() === 'nobody' ? undefined : (signedInNow() === 'other' ? other : session).session()) }} />
  },
}

const frameAddress = '/iframe.html?id=record-page-back-to-the-filtered-list--in-a-frame&viewMode=story'

const renderFrame = () => {
  forgetStories()
  return <iframe title="The app" src={frameAddress} className="h-screen w-full" />
}

/** The app in the frame, once it shows, and how the browser brings its page back from the back-forward cache. */
const framed = async (canvasElement: HTMLElement) => {
  const frame = canvasElement.querySelector('iframe')!
  const page = () => frame.contentWindow!
  const root = () => page().document.body
  const drawn = () => waitFor(() => expect(root().querySelector('main')).not.toBeNull(), { timeout: 10_000 })
  await drawn()
  const bringBack = () => page().dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  /** Brings the page back after `who` took over in another tab, which leaves this tab's storage as it was, and waits for it to load again. */
  const bringBackTo = async (who: 'other' | 'nobody') => {
    const first = page().document
    window.sessionStorage.setItem(signedInKey, who)
    // The frame loads this story where a server has the app
    page().history.replaceState(page().history.state, '', frameAddress)
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
    bringBack()
    expect(page().getComputedStyle(root()).visibility).toBe('hidden')
    await loaded
    expect(page().document).not.toBe(first)
  }
  const expectNoTrace = () => expect(decodeURIComponent(JSON.stringify([page().history.state, { ...window.sessionStorage }]))).not.toMatch(/Fix the leak|status = 'open'/)
  return { page, root, drawn, bringBack, bringBackTo, expectNoTrace }
}

export const BroughtBackChecks: StoryObj = {
  name: 'A page the browser brings back to another account loads again, without a trace of the first (checks)',
  tags: ['play', '!dev'],
  render: renderFrame,
  play: async ({ canvasElement }) => {
    const { root, drawn, bringBackTo, expectNoTrace } = await framed(canvasElement)
    await openClient(root())
    await bringBackTo('other')
    await drawn()
    await heading(root(), 'Ada de Vries')
    expect(trailLinks(root())).toEqual(['/clients'])
    expectNoTrace()
  },
}

export const BroughtBackSignedOutChecks: StoryObj = {
  name: 'A page the browser brings back after a sign-out in another tab loads again (checks)',
  tags: ['play', '!dev'],
  render: renderFrame,
  play: async ({ canvasElement }) => {
    const { root, bringBackTo, expectNoTrace } = await framed(canvasElement)
    await openClient(root())
    await bringBackTo('nobody')
    expect(await within(root()).findByLabelText('Email', undefined, { timeout: 10_000 })).toBeVisible()
    await waitFor(expectNoTrace)
  },
}

export const BroughtBackToTheSameReaderChecks: StoryObj = {
  name: 'A page the browser brings back to the same person keeps what they typed (checks)',
  tags: ['play', '!dev'],
  render: renderFrame,
  play: async ({ canvasElement }) => {
    const { page, root, bringBack } = await framed(canvasElement)
    await openList(root())
    await openJob(root())
    await follow(root(), 'Edit')
    await userEvent.type(await main(root()).findByDisplayValue('Fix the leak'), ' today')
    const first = page().document
    bringBack()
    // Hidden until the server says who is there
    expect(page().getComputedStyle(root()).visibility).toBe('hidden')
    await waitFor(() => expect(page().getComputedStyle(root()).visibility).toBe('visible'))
    expect(page().document).toBe(first)
    expect(main(root()).getByDisplayValue('Fix the leak today')).toBeVisible()
    expect(trailLinks(root())).toHaveLength(1)
  },
}

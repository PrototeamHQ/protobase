import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import type { ReplicaState } from '@protobase/client'
import { AppShell } from '../../app-shell/app-shell'
import type { ShellUser } from '../../app-shell/profile-menu'
import { sampleNavGroups } from '../../app-shell/nav-fixtures'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { MetaGate } from '../meta-gate'
import { Router } from '../router'
import { ReplicaNotice } from './replica-notice'

const meta = { title: 'Replica notice' } satisfies Meta
export default meta

const user: ShellUser = { name: 'Sample User', email: 'sample@example.test', initials: 'SU', hue: 250, role: 'Admin', roleTone: 'violet' }

/** Answers `/meta` as a server on a read replica, with how its replication stands, which a story changes. */
const fakeServer = () => {
  const state: { replica: ReplicaState; down: boolean } = { replica: { replication: 'streaming' }, down: false }
  const fetch = async (input: RequestInfo | URL) => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    const url = String(input)
    if (!url.endsWith('/api/meta')) throw new Error(`Unexpected request ${url}`)
    if (state.down) return Response.json({ title: 'Database restarting', status: 503, slug: 'database-restarting' }, { status: 503, headers: { 'content-type': 'application/problem+json' } })
    const body = { appName: 'Shop', protobaseVersion: '0.14.2', resources: [], views: [], permissions: {}, replica: state.replica }
    return Response.json(body, { headers: { etag: `"${state.replica.replication}"` } })
  }
  return { state, fetch }
}

/** The app's shell as the app wires it: the notice below the top bar. */
const Shell = () => (
  <div className="h-screen">
    <AppShell navGroups={sampleNavGroups} sidebarMode="text-small" activeItem="orders" breadcrumb={['Orders']} user={user} banner={<ReplicaNotice />}>
      <div className="p-6 text-muted-foreground">Page content</div>
    </AppShell>
  </div>
)

const focusWindow = () => window.dispatchEvent(new Event('focus'))

const server = fakeServer()

/** The status region that announces the notice, mounted on a replica before the notice shows. */
const announcer = (canvasElement: HTMLElement) => canvasElement.querySelector('p[role="status"]')

/**
 * On a read replica, the notice shows while its replication is disconnected, with how new the newest change is, and
 * goes once it streams again, each as the page reads `/meta` again. A status region, there all along, announces it.
 */
export const ShowsWhileDisconnected: StoryObj = {
  tags: ['play'],
  render: () => (
    <Router initialUrl="/">
      <ApiProvider fetch={server.fetch}>
        <MetaGate>
          <Shell />
        </MetaGate>
      </ApiProvider>
    </Router>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('Page content')
    expect(canvas.queryByRole('region', { name: 'Outdated data' })).toBeNull()
    const status = announcer(canvasElement)
    expect(status).toHaveTextContent(/^$/)

    server.state.replica = { replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' }
    focusWindow()
    const notice = await canvas.findByRole('region', { name: 'Outdated data' })
    expect(notice).toHaveTextContent('This data may be outdated: replication from the main database is disconnected')
    expect(notice).toHaveTextContent('The newest change here is from')
    expect(announcer(canvasElement)).toBe(status)
    expect(status).toHaveTextContent('This data may be outdated: replication from the main database is disconnected')

    server.state.replica = { replication: 'streaming' }
    focusWindow()
    await waitFor(() => expect(canvas.queryByRole('region', { name: 'Outdated data' })).toBeNull())
    expect(status).toHaveTextContent(/^$/)
  },
}

const failing = fakeServer()
failing.state.replica = { replication: 'disconnected' }

/** A form holding input, which a page drawn anew would lose. */
const Draft = () => (
  <label className="flex items-center gap-2 p-6">
    Notes <input className="border" />
  </label>
)

/** A read of `/meta` that fails, as a replica's poll may, keeps the app and what it holds, with the notice it had. */
export const KeepsTheAppWhenAReadFails: StoryObj = {
  tags: ['play'],
  render: () => (
    <Router initialUrl="/">
      <ApiProvider fetch={failing.fetch}>
        <MetaGate>
          <AppShell navGroups={sampleNavGroups} sidebarMode="text-small" activeItem="orders" breadcrumb={['Orders']} user={user} banner={<ReplicaNotice />}>
            <Draft />
          </AppShell>
        </MetaGate>
      </ApiProvider>
    </Router>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Notes' }), 'Half a thought')
    await canvas.findByRole('region', { name: 'Outdated data' })

    failing.state.down = true
    focusWindow()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(canvas.queryByText('Cannot reach the API')).toBeNull()
    expect(canvas.getByRole('textbox', { name: 'Notes' })).toHaveValue('Half a thought')
    expect(canvas.getByRole('region', { name: 'Outdated data' })).toBeVisible()
  },
}

const behind: MetaData = { etag: '"behind"', appName: 'Shop', replica: { replication: 'behind', replayedAt: '2026-08-01T12:00:00.000Z' }, resources: {}, views: {}, pages: {}, permissions: {} }

/** The notice of a replica far behind, as it stands below the top bar. */
const Behind = () => (
  <Router initialUrl="/">
    <MetaContext.Provider value={behind}>
      <Shell />
    </MetaContext.Provider>
  </Router>
)

export const FarBehindLight: StoryObj = { parameters: { layout: 'fullscreen' }, render: () => <Behind /> }

export const FarBehindDark: StoryObj = { parameters: { layout: 'fullscreen' }, globals: { theme: 'dark' }, render: () => <Behind /> }

export const FarBehindOnPhone: StoryObj = {
  tags: ['play', 'phone'],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone360' } },
  render: () => <Behind />,
  play: async ({ canvasElement }) => {
    const notice = await within(canvasElement).findByRole('region', { name: 'Outdated data' })
    expect(notice).toHaveTextContent('replication from the main database is far behind')
    expect(notice).toBeVisible()
  },
}

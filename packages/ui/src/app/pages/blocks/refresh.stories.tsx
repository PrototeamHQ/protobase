import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type Client } from '@protobase/client'
import { compileReadPlan, Field, LogStream, Refresh, type LayoutNode, type LogPage } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Composed pages/Refresh and LogStream', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// A build's page: its status, read again every second while it builds, and its log, tailed from the app's function

const builds = resource('builds')
  .table('builds')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), status: f.text() })
  .primaryKey((r) => r.id)

const models = { builds: builds.toModel() }

const following = Refresh({ every: 1, when: "status = 'building'", children: Field({ source: 'status', label: 'Status' }) })
const log = LogStream({ function: 'build-log', query: { build: '{{id}}' }, every: 1, title: 'Build log', emptyText: 'The build printed nothing.' })

// The server plans each block tree for its caller; the fake one serves the views as given, so the story plans them as the server would
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'builds' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })

const buildsView = view<typeof builds>('builds')
  .names({ singular: 'Build', plural: 'Builds' })
  .title((r) => r.name)
  .layout(() => [l.blocks(following), l.blocks(log)])

// The log's pages by cursor: the first read has none, each later one the `next` of the one before
const pages: Record<string, LogPage> = {
  start: { lines: ['Installing packages', { text: 'warning: a peer is missing', tone: 'error' }], next: 2 },
  '2': { lines: [{ text: 'Linking the bundle', time: '12:04:31', step: 'build' }, { text: 'Built in 4 s', tone: 'muted' }], next: 3, done: true },
}

/** What the page asked the log's function, and the rows the fake server holds, so a play can change them. */
const asked: Array<Record<string, string>> = []
let stored: Record<string, Array<Record<string, unknown>>> = {}

const BuildPage = () => {
  const [client] = useState(() => {
    const created = fakeApi({ resources: Object.values(models), views: [withPlans(buildsView.toModel())], rows: { builds: [{ id: 4, name: 'Build 4', status: 'building' }] } })
    stored = created.rows
    const invoke = (async (name: string, options?: { query?: Record<string, string> }) => {
      if (name !== 'build-log') throw new Error(`no function ${name}`)
      const query = options?.query ?? {}
      asked.push(query)
      return pages[query.after ?? 'start']
    }) as Client['invoke']
    return { ...created.client, invoke }
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/builds/4" />
    </div>
  )
}

/** A build running: its status followed, its log growing. */
export const Building: StoryObj = { name: 'A build running', render: () => <BuildPage /> }

export const Checks: StoryObj = {
  ...Building,
  name: 'The status follows the server while it builds, and the log grows until it ends (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const logged = await canvas.findByRole('log')
    expect(within(logged).getByText('Installing packages')).toBeVisible()
    expect(within(logged).getByText('warning: a peer is missing')).toHaveClass('text-danger-text')
    expect(await within(logged).findByText('Built in 4 s', undefined, { timeout: 4000 })).toBeVisible()
    // A line's time and step, grey before what it says
    const linking = within(logged).getByText('Linking the bundle')
    expect(within(linking).getByText('12:04:31')).toHaveClass('text-muted-foreground')
    expect(within(linking).getByText('build')).toHaveClass('text-muted-foreground')
    expect(asked.slice(0, 2)).toEqual([{ build: '4' }, { build: '4', after: '2' }])
    // The server finishes the build: the page reads its status again within a second or so
    expect(await canvas.findByText('building')).toBeVisible()
    stored.builds![0]!.status = 'done'
    expect(await canvas.findByText('done', undefined, { timeout: 4000 })).toBeVisible()
    // The log ended, so it is not read again
    const reads = asked.length
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await waitFor(() => expect(asked.length).toBe(reads))
  },
}

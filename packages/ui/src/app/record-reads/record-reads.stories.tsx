import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession, type Client } from '@protobase/client'
import { f, l, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Record page/Reads', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@repairs.example', name: 'Pip', role: 'admin' })

const tasks = resource('tasks').table('tasks').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id).history().comments()
const claims = resource('claims').table('claims').fields({ id: f.integer().readOnly(), task_id: f.relation('tasks'), who: f.text() }).primaryKey((r) => r.id)

type Call = { method: string; resource: string; at: number }

// The record's own read answers only once the page has started every read its sections make, or after a second,
// so a section that waited for the record would never have started by then
const heldClient = (client: Client, calls: Call[]) => {
  let started: () => void
  const sectionsStarted = new Promise<void>((resolve) => (started = resolve))
  const log = (method: string, resource: unknown) => {
    calls.push({ method, resource: String(resource), at: performance.now() })
    const methods = new Set(calls.map((call) => call.method))
    if (methods.has('search') && methods.has('history') && methods.has('comments')) started()
  }
  return {
    ...client,
    get: async (...args: Parameters<Client['get']>) => {
      log('get', args[0])
      await Promise.race([sectionsStarted, new Promise((resolve) => setTimeout(resolve, 1000))])
      log('got', args[0])
      return client.get(...args)
    },
    search: (...args: Parameters<Client['search']>) => (log('search', args[0]), client.search(...args)),
    history: (...args: Parameters<Client['history']>) => (log('history', args[0]), client.history(...args)),
    comments: (...args: Parameters<Client['comments']>) => (log('comments', args[0]), client.comments(...args)),
  } as Client
}

const calls: Call[] = []

const Task = () => {
  const [api] = useState(() => {
    calls.length = 0
    const fake = fakeApi({
      resources: [tasks.toModel(), claims.toModel()],
      views: [
        view<typeof tasks>('tasks')
          .title((r) => r.title)
          .layout((r) => [l.section('Task', [r.title]), l.related('Claims', { resource: 'claims', field: 'task_id', columns: ['who'] }), l.history(), l.comments()])
          .toModel(tasks.toModel()),
      ],
      rows: { tasks: [{ id: 1, title: 'Fix the brakes' }], claims: [{ id: 1, task_id: 1, who: 'Sam' }] },
    })
    return { ...fake, client: heldClient(fake.client, calls) }
  })
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/tasks/1" workspace="Repairs" />
    </div>
  )
}

export const OneWave: StoryObj = { name: 'Related records, history and comments read with the record', render: () => <Task /> }

export const OneWaveChecks: StoryObj = {
  ...OneWave,
  name: 'Related records, history and comments read with the record (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Sam')).toBeTruthy()
    const got = calls.find((call) => call.method === 'got')!
    // The claims, the history and the comments are asked for before the record answers
    for (const method of ['search', 'history', 'comments']) expect(calls.find((call) => call.method === method)!.at).toBeLessThan(got.at)
    // The claims section drew from the read the page started, reading nothing again
    expect(calls.filter((call) => call.method === 'search')).toHaveLength(1)
  },
}

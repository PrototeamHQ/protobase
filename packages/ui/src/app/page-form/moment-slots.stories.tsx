import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Form, Input, Link, Page, RecordCard, page } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

// A snapshot's name made up of the moment the form opens, and a link that names a backup's moment, both as the
// reader's clock reads them

const meta = { title: 'Page form/Moments in the reader’s time zone', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const backups = resource('backups').table('backups').fields({ id: f.integer().readOnly().filterable().sortable(), taken_at: f.timestamp() }).primaryKey((r) => r.id)

const snapshots = page(
  'snapshots',
  Page({
    title: 'Snapshots',
    children: [
      Form({ submit: 'Take a snapshot', call: 'take-snapshot', children: Input({ name: 'name', label: 'Name', defaultValue: 'Snapshot {{@now.date}} {{@now.time}}' }) }),
      RecordCard({ title: 'Last backup', resource: 'backups', sort: ['id desc'], children: Link({ to: { kind: 'page', page: 'snapshots', params: { restore: '{{@local.datetime.taken_at}}' } }, children: 'Restore this backup' }) }),
    ],
  }),
)

const takenAt = '2026-07-01T22:00:00Z'
// What the reader's clock reads, as the browser running the story has it
const local = (at: Date) => {
  const two = (value: number) => String(value).padStart(2, '0')
  return { date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, time: `${two(at.getHours())}:${two(at.getMinutes())}` }
}

const Snapshots = () => {
  const [api] = useState(() => fakeApi({ resources: [backups.toModel()], views: [view<typeof backups>('backups').toModel()], pages: [snapshots.toModel()], rows: { backups: [{ id: 1, taken_at: takenAt }] } }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/snapshots" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "An input's default and a link's value read the reader's clock (checks)",
  render: () => <Snapshots />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const name = (await canvas.findByRole('textbox', { name: 'Name' })) as HTMLInputElement
    const now = local(new Date())
    expect(name.value).toMatch(new RegExp(`^Snapshot ${now.date} \\d{2}:\\d{2}$`))
    const taken = local(new Date(takenAt))
    const link = await canvas.findByRole('link', { name: 'Restore this backup' })
    expect(new URL(link.getAttribute('href')!, 'http://app').searchParams.get('restore')).toBe(`${taken.date} ${taken.time}`)
  },
}

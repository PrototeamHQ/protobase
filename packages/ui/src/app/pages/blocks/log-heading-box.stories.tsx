import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { LogStream, Page, compileReadPlan, page, type LogPage } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A build's log heads a part of the page of its own, with a level-2 title, and its box goes by a name of its own

const meta = { title: 'Composed pages/A log with a level-2 title and a named box', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const build = page('build', Page({ title: 'Build', children: LogStream({ function: 'build-output', title: 'Log', titleLevel: 2, box: true, boxLabel: 'build-log' }) })).toModel()

const Build = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...build, reads: compileReadPlan(build.tree, { models: {} }).plan }] }).client
    const invoke = async (): Promise<LogPage> => ({ lines: ['install done'], done: true })
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/build" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'The log is headed by a level-2 Log, and its box is named build-log (checks)',
  render: () => <Build />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { level: 2, name: 'Log' })).toBeVisible()
    expect(canvas.getByRole('region', { name: 'Log' })).toBeVisible()
    const box = canvas.getByRole('log', { name: 'build-log' })
    expect(within(box).getByText('install done')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A log with a level-2 title on a phone', tags: ['play', 'phone'] }

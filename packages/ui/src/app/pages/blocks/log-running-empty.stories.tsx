import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { LogStream, Page, compileReadPlan, page, type LogPage } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A build log says so under its lines while the build runs, and one no longer kept says that in the function's own
// words in place of the block's

const meta = { title: 'Composed pages/A log while it runs, and one not kept', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const build = page('build', Page({ title: 'Build', children: LogStream({ function: 'build-log', every: 1, title: 'Build log', emptyText: 'The build printed nothing.', runningText: 'Building: new lines appear as they come.' }) })).toModel()

/** Whether the build has ended, which the story sets. */
let ended = false
/** Holds the first answer back until the story lets it go. */
let firstAnswer: Promise<void> = Promise.resolve()
let releaseFirst = () => {}

const Build = ({ kept }: { kept: boolean }) => {
  const [client] = useState(() => {
    ended = false
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...build, reads: compileReadPlan(build.tree, { models: {} }).plan }] }).client
    const invoke = async (_name: string, options?: InvokeOptions): Promise<LogPage> => {
      if (!kept) return { lines: [], done: true, emptyText: 'No log is kept for this build any more.' }
      const after = (options?.query as { after?: string } | undefined)?.after
      if (after === undefined) {
        await firstAnswer
        return { lines: ['install done'], next: 1 }
      }
      return ended ? { lines: ['build done'], next: 2, done: true } : { lines: [], next: 1 }
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/build" />
    </div>
  )
}

export const Running: StoryObj = {
  name: 'A running log says so under its lines until it ends (checks)',
  render: () => <Build kept />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('install done')).toBeVisible()
    const running = canvas.getByText('Building: new lines appear as they come.')
    // Under the lines
    expect(canvas.getByRole('log').compareDocumentPosition(running) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    ended = true
    expect(await canvas.findByText('build done', {}, { timeout: 4000 })).toBeVisible()
    await waitFor(() => expect(canvas.queryByText('Building: new lines appear as they come.')).toBeNull())
  },
}

export const BeforeItsFirstAnswer: StoryObj = {
  name: 'Before its first answer, a log shows no running line (checks)',
  render: () => {
    firstAnswer = new Promise((resolve) => (releaseFirst = resolve))
    return <Build kept />
  },
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('heading', { name: 'Build log' })).toBeVisible()
    expect(canvas.queryByText('Building: new lines appear as they come.')).toBeNull()
    releaseFirst()
    expect(await canvas.findByText('install done')).toBeVisible()
    expect(canvas.getByText('Building: new lines appear as they come.')).toBeVisible()
    firstAnswer = Promise.resolve()
  },
}

export const NotKept: StoryObj = {
  name: "A log no longer kept says so in the function's words (checks)",
  render: () => <Build kept={false} />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('No log is kept for this build any more.')).toBeVisible()
    expect(canvas.queryByText('The build printed nothing.')).toBeNull()
    expect(canvas.queryByText('Building: new lines appear as they come.')).toBeNull()
  },
}

export const RunningOnAPhone: StoryObj = { ...Running, name: 'A running log on a phone', tags: ['play', 'phone'] }

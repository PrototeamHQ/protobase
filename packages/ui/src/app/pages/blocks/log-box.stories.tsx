import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { LogStream, Page, compileReadPlan, page, type LogPage } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A build log in a box of its own: it follows the newest line while the reader stays at its end, and stays where they
// scrolled up to while lines keep coming

const meta = { title: 'Composed pages/A log in a box of its own', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const lines = (from: number, count: number) => Array.from({ length: count }, (_, at) => ({ text: `step ${from + at} done`, time: `12:0${(from + at) % 10}:00`, step: 'build' }))
const build = page('build', Page({ title: 'Build', children: LogStream({ function: 'build-log', every: 1, title: 'Build log', box: true }) })).toModel()

/** How far the log has gone; the story moves it on. */
let served = 0

const Build = () => {
  const [client] = useState(() => {
    served = 0
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...build, reads: compileReadPlan(build.tree, { models: {} }).plan }] }).client
    const invoke = async (_name: string, options?: InvokeOptions) => {
      const after = Number((options?.query as { after?: string } | undefined)?.after ?? 0)
      const page: LogPage = after < served ? { lines: lines(after, served - after), next: served } : { lines: [], next: after }
      return page
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/build" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: 'A live log follows its end in its own box, unless the reader scrolled up (checks)',
  render: () => <Build />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    served = 60
    const log = await canvas.findByRole('log', { name: 'Build log' })
    await waitFor(() => expect(within(log).getByText('step 59 done')).toBeInTheDocument())
    // A box of its own, scrolled to its newest line
    expect(log.scrollHeight).toBeGreaterThan(log.clientHeight)
    await waitFor(() => expect(log.scrollTop + log.clientHeight).toBeGreaterThanOrEqual(log.scrollHeight - 8))
    // More lines come: it follows them
    served = 80
    await waitFor(() => expect(within(log).getByText('step 79 done')).toBeInTheDocument(), { timeout: 4000 })
    await waitFor(() => expect(log.scrollTop + log.clientHeight).toBeGreaterThanOrEqual(log.scrollHeight - 8))
    // The reader scrolls up: new lines leave them where they are
    log.scrollTop = 0
    log.dispatchEvent(new Event('scroll'))
    served = 100
    await waitFor(() => expect(within(log).getByText('step 99 done')).toBeInTheDocument(), { timeout: 4000 })
    expect(log.scrollTop).toBe(0)
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: 'A live log in its own box on a phone', tags: ['play', 'phone'] }

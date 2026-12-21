import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { ApiError, createStaticSession, type InvokeOptions } from '@protobase/client'
import { LogStream, Page, compileReadPlan, page, type LogPage } from '@protobase/layout'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// A build log whose read fails after its first lines: it says only what the server said, in a red line, and keeps the
// lines it read

const meta = { title: 'Composed pages/A log that fails in a line', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const buildPage = (failure: 'line' | 'replace') => page('build', Page({ title: 'Build', children: LogStream({ function: 'build-log', every: 1, title: 'Build log', emptyText: 'The build printed nothing.', failure }) })).toModel()

const Build = ({ failure = 'line', first = false }: { failure?: 'line' | 'replace'; first?: boolean }) => {
  const [client] = useState(() => {
    const build = buildPage(failure)
    const base = fakeApi({ resources: [], views: [], rows: {}, pages: [{ ...build, reads: compileReadPlan(build.tree, { models: {} }).plan }] }).client
    const invoke = async (_name: string, options?: InvokeOptions) => {
      if (!first && (options?.query as { after?: string } | undefined)?.after === undefined) return { lines: ['install done'], next: 1 } satisfies LogPage
      throw new ApiError({ type: 'urn:protobase:problem:bad-gateway', title: 'Bad Gateway', status: 502, detail: 'The build server did not answer' })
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
  name: "A log's failed read says the server's words alone, in red (checks)",
  render: () => <Build />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const alert = await canvas.findByRole('alert', {}, { timeout: 4000 })
    expect(alert).toHaveTextContent(/^The build server did not answer$/)
    expect(alert.className).toMatch(/text-danger-text/)
    expect(canvas.queryByText(/Could not load/)).toBeNull()
    expect(within(canvas.getByRole('log')).getByText('install done')).toBeVisible()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: "A log's failed read in a line on a phone", tags: ['play', 'phone'] }

export const Replaces: StoryObj = {
  name: "With replace, a log's failed read takes the place of its lines (checks)",
  render: () => <Build failure="replace" />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const alert = await canvas.findByRole('alert', {}, { timeout: 4000 })
    expect(alert).toHaveTextContent(/^The build server did not answer$/)
    expect(canvas.queryByRole('log')).toBeNull()
    expect(canvas.queryByText('install done')).toBeNull()
  },
}

export const FirstReadFails: StoryObj = {
  name: "A log whose first read fails says only that, not its empty text (checks)",
  render: () => <Build failure="replace" first />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('alert')).toHaveTextContent(/^The build server did not answer$/)
    expect(canvas.queryByText('The build printed nothing.')).toBeNull()
  },
}

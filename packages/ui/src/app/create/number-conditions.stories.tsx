import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CreatePage, FieldInput, Show, Text } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Conditions on a number', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const samples = resource('samples').table('samples').fields({ id: f.integer().readOnly(), level: f.decimal({ precision: 20, scale: 6 }) }).primaryKey((r) => r.id)
const samplesView = view<typeof samples>('samples')
  .fields((r) => ({ level: r.level.label('Level') }))
  .createPage(CreatePage({ children: [FieldInput({ source: 'level' }), Show({ when: '@form.level > 30.5', children: Text({ children: 'Too high, measure again.' }) })] }))

// What was created, for the story's checks
const saved: Array<Record<string, unknown>> = []

// A Dutch app, as its /meta says, in an English browser: the comma stands before the fraction, the point groups thousands
const Samples = () => {
  const [client] = useState(() => {
    saved.length = 0
    const { client } = fakeApi({ resources: [samples.toModel()], views: [samplesView.toModel()], rows: { samples: [] }, afterWrite: (_, row) => void saved.push(row) })
    const meta: typeof client.meta = async (...asked) => {
      const answer = await client.meta(...asked)
      return answer.status === 'modified' ? { ...answer, meta: { ...answer.meta, locale: 'nl' } } : answer
    }
    return { ...client, meta }
  })
  return <div className="h-screen"><App client={client} auth={session} locale="en" initialUrl="/samples/new" /></div>
}

export const TypedWithACommaChecks: StoryObj = {
  name: 'A number typed with a comma (checks)',
  tags: ['play', '!dev'],
  render: () => <Samples />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const level = await canvas.findByLabelText(/Level/)
    expect([navigator.language.slice(0, 2), document.documentElement.lang]).toEqual(['en', 'nl'])
    const warning = () => canvas.queryByText('Too high, measure again.')
    await userEvent.type(level, '30,5')
    expect(warning()).toBeNull()
    await userEvent.type(level, '1')
    await waitFor(() => expect(warning()).toBeVisible())
    await userEvent.clear(level)
    await waitFor(() => expect(warning()).toBeNull())
    await userEvent.type(level, '1.234')
    await waitFor(() => expect(warning()).toBeVisible())
    // What is no number warns of nothing
    await userEvent.type(level, ',x')
    await waitFor(() => expect(warning()).toBeNull())
    // What is sent is what was compared
    await userEvent.clear(level)
    await userEvent.type(level, '30,51')
    await waitFor(() => expect(warning()).toBeVisible())
    await userEvent.click(canvasElement.querySelector('button[type="submit"]')!)
    await waitFor(() => expect(saved).toEqual([expect.objectContaining({ level: '30.51' })]))
  },
}

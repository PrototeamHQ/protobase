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

// In Dutch, where the comma stands before the fraction and the point groups thousands
const Samples = () => {
  const [api] = useState(() => fakeApi({ resources: [samples.toModel()], views: [samplesView.toModel()], rows: { samples: [] } }))
  return <div className="h-screen"><App client={api.client} auth={session} locale="nl" initialUrl="/samples/new" /></div>
}

export const TypedWithACommaChecks: StoryObj = {
  name: 'A number typed with a comma (checks)',
  tags: ['play', '!dev'],
  render: () => <Samples />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const level = await canvas.findByLabelText(/Level/)
    const warning = () => canvas.queryByText('Too high, measure again.')
    await userEvent.type(level, '30,5')
    expect(warning()).toBeNull()
    await userEvent.type(level, '1')
    await waitFor(() => expect(warning()).toBeVisible())
    await userEvent.clear(level)
    await waitFor(() => expect(warning()).toBeNull())
    await userEvent.type(level, '1.234')
    await waitFor(() => expect(warning()).toBeVisible())
  },
}

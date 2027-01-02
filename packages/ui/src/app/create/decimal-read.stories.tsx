import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { CreatePage, FieldInput } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/A decimal others read, in Dutch', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A sample is taken with a meter that reads as far as its level, and the function that gives the defaults reads the level too
const meters = resource('meters').table('meters').fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text().filterable(), reach: f.decimal({ precision: 20, scale: 3 }).filterable() }).primaryKey((r) => r.id)
const samples = resource('samples').table('samples').fields({ id: f.integer().readOnly(), level: f.decimal({ precision: 20, scale: 3 }), meter_id: f.relation('meters').optional() }).primaryKey((r) => r.id)
const samplesView = view<typeof samples>('samples')
  .fields((r) => ({ level: r.level.label('Level'), meter_id: r.meter_id.label('Meter').choices({ filter: 'reach >= {{@form.level}}' }) }))
  .createPage(CreatePage({ defaults: 'sample_defaults', defaultsQuery: { level: '{{@form.level}}' }, children: [FieldInput({ source: 'level' }), FieldInput({ source: 'meter_id' })] }))

// What the pickers filtered by and the function was asked, for the stories' checks
const read = { filters: new Set<string>(), levels: new Set<unknown>() }

const Samples = ({ url }: { url: string }) => {
  const [client] = useState(() => {
    read.filters.clear()
    read.levels.clear()
    const { client } = fakeApi({ resources: [meters.toModel(), samples.toModel()], views: [view<typeof meters>('meters').title((r) => r.name).toModel(), samplesView.toModel()], rows: { meters: [{ id: 1, name: 'Wide', reach: '2.000' }], samples: [{ id: 1, level: '1.234', meter_id: null }] } })
    const meta: typeof client.meta = async (...asked) => {
      const answer = await client.meta(...asked)
      return answer.status === 'modified' ? { ...answer, meta: { ...answer.meta, locale: 'nl' } } : answer
    }
    const list = (async (name: string, params?: { filter?: unknown }) => {
      if (name === 'meters' && String(params?.filter).includes('reach')) read.filters.add(String(params?.filter))
      return client.list(name, params as never)
    }) as typeof client.list
    const invoke = (async (_: string, options?: InvokeOptions) => {
      read.levels.add(options?.query?.level)
      return {}
    }) as typeof client.invoke
    return { ...client, meta, list, invoke }
  })
  return <div className="h-screen"><App client={client} auth={session} locale="en" initialUrl={url} /></div>
}

const opensThePicker = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement)
  expect(await canvas.findByRole('textbox', { name: /Level/ })).toHaveValue('1,234')
  await userEvent.click(await canvas.findByRole('combobox', { name: /Meter/ }))
  await waitFor(() => expect(read.filters.size).toBeGreaterThan(0))
  for (const filter of read.filters) expect(filter).toContain('reach >= 1.234')
}

export const OnANewRecord: StoryObj = {
  name: 'On a new record (checks)',
  tags: ['play', '!dev'],
  render: () => <Samples url="/samples/new?level=1.234" />,
  play: async ({ canvasElement }) => {
    await opensThePicker(canvasElement)
    await waitFor(() => expect([...read.levels]).toEqual(['1.234']))
  },
}

export const OnARecord: StoryObj = {
  name: 'On a stored record (checks)',
  tags: ['play', '!dev'],
  render: () => <Samples url="/samples/1" />,
  play: ({ canvasElement }) => opensThePicker(canvasElement),
}

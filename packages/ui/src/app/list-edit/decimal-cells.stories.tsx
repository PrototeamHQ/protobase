import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List/Editing a decimal in Dutch', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

const samples = resource('samples').table('samples').fields({ id: f.integer().readOnly().sortable(), name: f.text(), level: f.decimal({ precision: 20, scale: 3 }) }).primaryKey((r) => r.id)
const samplesView = view<typeof samples>('samples')
  .title((r) => r.name)
  .fields((r) => ({ name: r.name.label('Name'), level: r.level.label('Level') }))
  .list((r) => ({ columns: [r.name, r.level], sort: [[r.id, 'asc']], editable: [r.name, r.level] }))

// What each update sent, for the stories' checks
const sent: Array<Record<string, unknown>> = []

// A Dutch app, as its /meta says: the comma stands before the fraction, the point groups thousands
const Samples = ({ url }: { url: string }) => {
  const [client] = useState(() => {
    sent.length = 0
    const { client } = fakeApi({ resources: [samples.toModel()], views: [samplesView.toModel()], rows: { samples: [{ id: 1, name: 'Boiler', level: '1.234' }] } })
    const meta: typeof client.meta = async (...asked) => {
      const answer = await client.meta(...asked)
      return answer.status === 'modified' ? { ...answer, meta: { ...answer.meta, locale: 'nl' } } : answer
    }
    const update: typeof client.update = (name, key, values, ...rest) => {
      sent.push(values as Record<string, unknown>)
      return client.update(name, key, values, ...rest)
    }
    return { ...client, meta, update }
  })
  return <div className="h-screen"><App client={client} auth={session} locale="en" initialUrl={url} /></div>
}

export const InAListCell: StoryObj = {
  name: 'In a list cell (checks)',
  tags: ['play', '!dev'],
  render: () => <Samples url="/samples" />,
  play: async ({ canvasElement }) => {
    const cell = async () => within((await within(canvasElement).findByText('Boiler')).closest<HTMLElement>('[role=row]')!).getAllByRole('gridcell')[1]!
    const open = async () => {
      await userEvent.dblClick(await cell())
      return within(await cell()).findByRole('textbox')
    }
    // Opened and left as it was, it is no change
    expect(await open()).toHaveValue('1,234')
    await userEvent.keyboard('{Tab}')
    await waitFor(async () => expect(within(await cell()).queryByRole('textbox')).toBeNull())
    expect(sent).toEqual([])

    const level = await open()
    await userEvent.type(level, '{Backspace}5{Enter}')
    await waitFor(() => expect(sent).toEqual([{ level: '1.235' }]))
  },
}

export const OnTheRecordPage: StoryObj = {
  name: 'On the record page (checks)',
  tags: ['play', '!dev'],
  render: () => <Samples url="/samples/1" />,
  play: async ({ canvasElement }) => {
    const level = await within(canvasElement).findByRole('textbox', { name: /Level/ })
    expect(level).toHaveValue('1,234')
    await userEvent.type(level, '{Backspace}5')
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Bewaren' }))
    await waitFor(() => expect(sent).toEqual([{ level: '1.235' }]))
  },
}

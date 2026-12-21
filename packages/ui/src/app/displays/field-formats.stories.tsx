import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'List page/Field formats', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'pip', email: 'pip@volumes.example', name: 'Pip', role: 'admin' })

const volumes = resource('volumes')
  .table('volumes')
  .fields({ id: f.integer().readOnly(), name: f.text(), size: f.bigint().optional(), unchecked: f.boolean() })
  .primaryKey((r) => r.id)

// A size in bytes, and a flag shown only as an icon while it is set
const volumesView = (display: 'cards' | 'table') =>
  view<typeof volumes>('volumes')
    .title((r) => r.name)
    .fields((r) => ({ size: r.size.format('bytes'), unchecked: r.unchecked.format('icon', { icon: 'circle-help', label: 'Not checked yet' }) }))
    .list((r, d) => ({ columns: [r.name, r.size, r.unchecked], displays: [d.cards({ meta: [r.size, r.unchecked] })], default: display }))

const Volumes = ({ display }: { display: 'cards' | 'table' }) => {
  const [api] = useState(() =>
    fakeApi({
      resources: [volumes.toModel()],
      views: [volumesView(display).toModel(volumes.toModel())],
      rows: {
        volumes: [
          { id: 1, name: 'root', size: '1610612736', unchecked: true },
          { id: 2, name: 'scratch', size: '512', unchecked: false },
          { id: 3, name: 'archive', size: null, unchecked: false },
        ],
      },
    }),
  )
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl="/volumes" workspace="Pip's volumes" />
    </div>
  )
}

export const Cards: StoryObj = { name: 'Bytes and icon formats on cards', render: () => <Volumes display="cards" /> }

export const CardsChecks: StoryObj = {
  ...Cards,
  name: 'Bytes and icon formats on cards (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText('1.5 GiB')).toBeVisible()
    await expect(canvas.getByText('512 bytes')).toBeVisible()
    // Only the flag that is set shows, as its icon alone, named by its label
    const marks = canvas.getAllByRole('img', { name: 'Not checked yet' })
    await expect(marks).toHaveLength(1)
    await expect(marks[0]!.closest('li')).toHaveTextContent('root')
  },
}

export const Table: StoryObj = { name: 'Bytes and icon formats in a table', render: () => <Volumes display="table" /> }

export const TableChecks: StoryObj = {
  ...Table,
  name: 'Bytes and icon formats in a table (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const size = await canvas.findByText('1.5 GiB')
    await expect(size).toHaveAttribute('title', '1,610,612,736 bytes')
    await expect(canvas.getAllByRole('img', { name: 'Not checked yet' })).toHaveLength(1)
    await expect(canvas.queryByText('No')).toBeNull()
  },
}

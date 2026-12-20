import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { compileReadPlan, Reveal, Show, Text, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

const meta = { title: 'Record page/Reveal with its own masked text', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

// An app's API key: masked as the app writes it, a line once shown, and when it was last revealed, read again after
const apps = resource('apps')
  .table('apps')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), key_prefix: f.text(), secret_key: f.text().sensitive(), last_revealed: f.text().optional() })
  .primaryKey((r) => r.id)
const models = { apps: apps.toModel() }

const blocks = [
  Reveal({ field: 'secret_key', masked: '{{key_prefix}}••••', children: Text({ children: 'Paste it into .env.' }) }),
  Show({ when: '@reveal.secret_key.shown', children: Text({ children: 'Keep it out of your code.' }) }),
  Text({ children: 'Last revealed: {{last_revealed}}' }),
]
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'apps' }).plan } : item)
const withPlans = (model: ViewModel): ViewModel => ({ ...model, layout: model.layout.map(planned) })
const appsView = view<typeof apps>('apps')
  .title((r) => r.name)
  .fields((r) => ({ secret_key: r.secret_key.label('Secret key') }))
  .layout(() => blocks.map((block) => l.blocks(block)))

const AppPage = () => {
  const [client] = useState(() => {
    const row = { id: 2, name: 'shop', key_prefix: 'sb_secret_', last_revealed: 'never' }
    const created = fakeApi({ resources: Object.values(models), views: [withPlans(appsView.toModel())], rows: { apps: [row] } }).client
    // The server audits the reveal, which the record then says
    const reveal = async () => {
      row.last_revealed = 'just now'
      return 'sb_secret_51H8'
    }
    const get = async (name: string, key: string) => {
      const read = await created.get(name, key)
      return { ...read, record: { ...read.record, last_revealed: row.last_revealed } }
    }
    return { ...created, reveal, get } as typeof created
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/apps/2" />
    </div>
  )
}

export const Masked: StoryObj = {
  name: 'Its own masked text, a line while shown, and the page read again (checks)',
  render: () => <AppPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('sb_secret_••••')).toBeVisible()
    await waitFor(() => expect(canvas.getByText('Last revealed: never')).toBeVisible())
    expect(canvas.queryByText('Keep it out of your code.')).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Show Secret key' }))
    expect(await canvas.findByText('sb_secret_51H8')).toBeVisible()
    await waitFor(() => expect(canvas.getByText('Keep it out of your code.')).toBeVisible())
    // Its hint sits between the secret and Hide
    const hint = canvas.getByText('Paste it into .env.')
    expect(canvas.getByText('sb_secret_51H8').compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(hint.compareDocumentPosition(canvas.getByRole('button', { name: 'Hide Secret key' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(canvas.getByText('Last revealed: just now')).toBeVisible())
  },
}

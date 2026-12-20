import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { compileReadPlan, RecordCard, Reveal, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type LayoutItemModel, type ViewModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'

// An app's page shows the key of its development branch, a record of another resource around a part of the page: the
// branch is shown there, so the rail's related records do not count the branches as well, while the deploys do.

const meta = { title: 'Record page/A secret of a record around a part', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const apps = resource('apps').table('apps').fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text() }).primaryKey((r) => r.id)
const branches = resource('branches')
  .table('branches')
  .fields({ id: f.integer().readOnly().filterable().sortable(), app_id: f.relation('apps').filterable(), kind: f.text().filterable(), secret_key: f.text().sensitive() })
  .primaryKey((r) => r.id)
const deploys = resource('deploys').table('deploys').fields({ id: f.integer().readOnly().filterable().sortable(), app_id: f.relation('apps').filterable() }).primaryKey((r) => r.id)
const models = { apps: apps.toModel(), branches: branches.toModel(), deploys: deploys.toModel() }

const branchKey = RecordCard({ title: 'Development branch', resource: 'branches', filter: "app_id = '{{@root.id}}' AND kind = 'development'", children: Reveal({ field: 'secret_key', label: 'Show the branch key' }) })
const planned = (item: LayoutItemModel): LayoutItemModel => (item.kind === 'blocks' ? { ...item, reads: compileReadPlan(item.tree as LayoutNode, { models, root: 'apps' }).plan } : item)
const appsView = view<typeof apps>('apps').names({ singular: 'App', plural: 'Apps' }).title((r) => r.name).layout((r) => [l.section('App', [r.name]), l.blocks(branchKey)]).toModel()
const views: ViewModel[] = [{ ...appsView, layout: appsView.layout.map(planned) }, view<typeof branches>('branches').names({ singular: 'Branch', plural: 'Branches' }).toModel(), view<typeof deploys>('deploys').names({ singular: 'Deploy', plural: 'Deploys' }).toModel()]

const AppPage = () => {
  const [client] = useState(() => {
    const created = fakeApi({
      resources: Object.values(models),
      views,
      rows: { apps: [{ id: 2, name: 'shop' }], branches: [{ id: 5, app_id: 2, kind: 'development', secret_key: null }], deploys: [{ id: 9, app_id: 2 }] },
    }).client
    const reveal = async (resourceName: unknown, key: unknown, field: string) => `${String(resourceName)} ${String(key)} ${field}: sk_dev_51H8`
    return { ...created, reveal } as typeof created
  })
  return (
    <div className="min-h-screen">
      <App client={client} auth={session} initialUrl="/apps/2" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A branch's key around a part, the branches left off the related records (checks)",
  render: () => <AppPage />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Show the branch key' }))
    expect(await canvas.findByText('branches 5 secret_key: sk_dev_51H8')).toBeVisible()
    const related = within((await canvas.findByRole('heading', { name: 'Related records' })).parentElement!)
    expect(related.getByRole('link', { name: /Deploys/ })).toBeVisible()
    expect(related.queryByRole('link', { name: /Branches/ })).toBeNull()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { createStaticSession, type MetaShell } from '@protobase/client'
import { FunctionData, Show, Text, compileReadPlan, type LayoutNode } from '@protobase/layout'
import type { BlockElementModel, LayoutItemModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

// The top bar reads the workspace's billing as the app opens; a part of a record page reads the same function, so it
// draws at once from that answer, with no spinner first. The function answers once: a second read would never end.

const meta = { title: 'Composed pages/A read the page already holds', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

const planned = (tree: LayoutNode) => ({ tree, reads: compileReadPlan(tree, { models: {}, data: ['billing'] }).plan })
const shell: MetaShell = {
  // Read again on the way back from a payment, `?upgrade=done`; elsewhere the parameter is left out
  data: { billing: { function: 'workspace-billing', query: { upgrade: '{{@params.upgrade}}' } } },
  topBar: [planned(Show({ when: "@data.billing.plan = 'Pro'", children: Text({ as: 'span', children: 'Workspace on {{@data.billing.plan}}' }) }))],
}

const part = FunctionData({ name: 'billing', function: 'workspace-billing', query: { upgrade: '{{@params.upgrade}}' }, children: Text({ children: 'This objective is on the {{plan}} plan' }) })
const layout: LayoutItemModel[] = [{ kind: 'section', title: 'Objective', fields: ['title'] }, { kind: 'blocks', tree: part as unknown as BlockElementModel, reads: compileReadPlan(part, { models: {}, root: 'objectives' }).plan }]
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout, recordMode: 'read' as const } : view))

/** How often the billing function was asked. */
let asked = 0

const Objective = () => {
  const [client] = useState(() => {
    asked = 0
    window.history.replaceState(null, '', '/objectives/1')
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows, shell }).client
    const invoke = (name: string) => {
      if (name !== 'workspace-billing') return Promise.reject(new Error(`no function ${name}`))
      asked += 1
      return asked === 1 ? Promise.resolve({ plan: 'Pro' }) : new Promise(() => {})
    }
    return { ...base, invoke } as unknown as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "A record page's part draws at once from the top bar's read of its function (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByText('Workspace on Pro')).toBeVisible()
    expect(await canvas.findByText('This objective is on the Pro plan')).toBeVisible()
  },
}

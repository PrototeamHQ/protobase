import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Card, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

const meta = { title: 'Record page/Block action refused before its button', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

// Manage billing's refusal reads on its left, in the line of the button, as a billing card says it
const tree = Card({ title: 'Billing', children: Action({ name: 'manage_billing', failure: 'before' }) })
const blocks = l.blocks(tree as unknown as BlockElementModel, { actions: (a) => [a.flow('manage_billing', { label: 'Manage billing', steps: [{ call: 'billing-portal', body: { objective: '{{id}}' } }] })] })
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async () => {
      throw new Error('The billing portal is closed for now')
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives/1" />
    </div>
  )
}

export const Before: StoryObj = {
  name: "A block action's refusal shows before its button (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const manage = await canvas.findByRole('button', { name: 'Manage billing' })
    await userEvent.click(manage)
    const said = (await canvas.findAllByRole('alert')).find((alert) => alert.textContent === 'The billing portal is closed for now')!
    // In the button's own line, on its left
    expect(said.nextElementSibling).not.toBeNull()
    expect(said.parentElement).toContainElement(manage)
    expect(said.compareDocumentPosition(manage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

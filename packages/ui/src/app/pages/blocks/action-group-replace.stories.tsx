import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, ActionGroup, Card, Text, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

const meta = { title: 'Record page/A refusal in place of its part', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

// Sample data that failed to load offers Try again; when that is refused too, its refusal takes the part's place
const tree = Card({
  title: 'Sample data',
  children: ActionGroup({ line: 'replace', children: [Text({ children: 'The sample data could not be added.' }), Action({ name: 'retry' })] }),
})
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [a.flow('retry', { label: 'Try again', steps: [{ call: 'retry-sample-data', body: { objective: '{{id}}' } }] })],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async () => {
      throw new Error('The sample data is still being removed')
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives/1" />
    </div>
  )
}

export const Checks: StoryObj = {
  name: "Try again's refusal takes the place of its part (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }))
    expect(await canvas.findByRole('alert')).toHaveTextContent('The sample data is still being removed')
    expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(canvas.queryByText('The sample data could not be added.')).toBeNull()
    // The card around it stays, and no toast says it twice
    expect(canvas.getByRole('heading', { name: 'Sample data' })).toBeVisible()
    expect(within(document.body).queryByText(/Try again failed/)).toBeNull()
  },
}

export const OnAPhone: StoryObj = { ...Checks, name: "Try again's refusal takes the place of its part on a phone", globals: { viewport: { value: 'phone390' } }, tags: ['play', 'phone'] }

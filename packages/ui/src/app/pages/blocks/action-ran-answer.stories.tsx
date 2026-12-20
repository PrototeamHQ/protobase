import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, Card, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

const meta = { title: 'Record page/Action lines from the answer', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

// Merge and promote says one of two sentences, by what its call answered
const tree = Card({
  title: 'Promotion',
  children: Action({
    name: 'merge',
    ran: [
      { when: '@data.merge.merged', text: 'Merged #{{@data.merge.number}}: promoting {{title}} now.' },
      { text: 'Not merged: the pull request waits for its checks.' },
    ],
  }),
})
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [
    a.flow('merge', { label: 'Merge and promote', steps: [{ call: 'merge', name: 'merge', body: { objective: '{{id}}' } }] }),
  ],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

let merges = true

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async () => (merges ? { merged: true, number: 42 } : { merged: false })
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives/1" />
    </div>
  )
}

export const Merged: StoryObj = {
  name: 'The line for a call that merged (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    merges = true
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Merge and promote' }))
    expect(await canvas.findByText('Merged #42: promoting Ship the objectives page now.')).toBeVisible()
  },
}

export const NotMerged: StoryObj = {
  name: 'The line for a call that did not (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    merges = false
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Merge and promote' }))
    expect(await canvas.findByText('Not merged: the pull request waits for its checks.')).toBeVisible()
  },
}

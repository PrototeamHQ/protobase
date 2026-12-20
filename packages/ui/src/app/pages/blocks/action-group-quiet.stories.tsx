import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { Action, ActionGroup, Card, compileReadPlan } from '@protobase/layout'
import { l, type BlockElementModel } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { objectiveResources, objectiveRows, objectiveViews } from '../../testing/objectives-domain'

const meta = { title: 'Record page/Actions as one quiet part', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'manager' })

// A quiet Merge says nothing when it succeeds yet holds Cancel; the approvals' refusal reads in the group's own look
const tree = Card({
  title: 'Promotion',
  children: [
    ActionGroup({ hold: 'answered', lineClassName: 'text-[13px]', children: [Action({ name: 'merge' }), Action({ name: 'cancel_promotion' })] }),
    ActionGroup({ line: 'top', children: [Action({ name: 'approve_laptop' }), Action({ name: 'approve_phone' })] }),
  ],
})
const blocks = l.blocks(tree as unknown as BlockElementModel, {
  actions: (a) => [
    a.flow('merge', { label: 'Merge and promote', quiet: true, steps: [{ call: 'merge', body: { objective: '{{id}}' } }] }),
    a.flow('cancel_promotion', { label: 'Cancel promotion', steps: [{ call: 'cancel', body: { objective: '{{id}}' } }] }),
    a.flow('approve_laptop', { label: 'Approve laptop', steps: [{ call: 'approve', body: { device: 'laptop' } }] }),
    a.flow('approve_phone', { label: 'Approve phone', steps: [{ call: 'approve', body: { device: 'phone' } }] }),
  ],
})
const planned = { ...blocks, reads: compileReadPlan(tree, { models: Object.fromEntries(objectiveResources.map((model) => [model.name, model])), root: 'objectives' }).plan }
const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout: [{ kind: 'section' as const, title: 'Objective', fields: ['title'] }, planned] } : view))

let release: () => void = () => {}

const Objective = () => {
  const [client] = useState(() => {
    const base = fakeApi({ resources: objectiveResources, views, rows: objectiveRows }).client
    const invoke = async (name: string) => {
      if (name === 'approve') {
        await new Promise<void>((done) => (release = done))
        throw new Error('The device left the network')
      }
      return { ok: true }
    }
    return { ...base, invoke } as typeof base
  })
  return (
    <div className="h-screen">
      <App client={client} auth={session} initialUrl="/objectives/1" />
    </div>
  )
}

export const Quiet: StoryObj = {
  name: 'A quiet success says nothing, yet holds the part (checks)',
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Merge and promote' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Cancel promotion' })).toBeDisabled())
    expect(canvas.queryByText('Merge and promote: done')).toBeNull()
    expect(within(document.body).queryByText(/Merge and promote/, { selector: '[data-toast] *' })).toBeNull()
  },
}

export const OwnLook: StoryObj = {
  name: "The line in the group's own look (checks)",
  render: () => <Objective />,
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Cancel promotion' }))
    const line = await canvas.findByText('Cancel promotion: done')
    expect(line).toHaveClass('text-[13px]')
    expect(line).not.toHaveClass('text-sm')
  },
}
